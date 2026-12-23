import { CTEType, QueryColumnType, QueryTableType, QueryType } from '../types/queryTypes';
import { createEmptyColumn } from './columnUtils';
import { sqlTokens, SqlToken } from './sqlTokens';

export const CTE_DRAG_DATA_TYPE = 'application/x-query-cte';

export const visibleCtes = (query: QueryType, includeLocal = true): CTEType[] => {
  const ctes = query.ctes || [];
  const index = ctes.findIndex((cte) => cte.id === query.activeTab || cte.name === query.activeTab);
  if (index === -1) return ctes;
  const local = includeLocal ? ctes[index].query.ctes || [] : [];
  return [...local, ...ctes.slice(0, index)];
};

// The recursive term can read the anchor output before PostgreSQL adds SEARCH and CYCLE columns.
export const recursiveCteReference = (query: QueryType): CTEType | undefined => {
  const active = query.ctes?.find((cte) => cte.id === query.activeTab || cte.name === query.activeTab);
  return active?.recursive ? { ...active, search: undefined, cycle: undefined } : undefined;
};

const inferredColumnName = (column: QueryColumnType) => {
  const functionName = column.column_aggregate || column.column_single_line_function;
  if (functionName) return functionName.toLowerCase();
  if (column.selectLiteral !== undefined) return '?column?';
  if (column.column_name === column.column_name_original) return column.column_name;
  const expression = column.column_name.trim();
  if (column.column_name_original === undefined && /^[a-z_\u0080-\uffff][\w$\u0080-\uffff]*$/i.test(expression)) {
    return expression;
  }
  if (/^CASE\b/i.test(expression)) return 'case';
  return expression.match(/^([a-z_][\w$]*)\s*\(/i)?.[1].toLowerCase() || '?column?';
};

export const createCteTable = (cte: CTEType, requireWildcardColumns = false): QueryTableType => {
  const selectedColumns = (cte.query?.columns || []).filter((column) => column?.display_in_query);
  const sourceTables = cte.query?.tables || [];
  const tableId = -1;

  const outputs = selectedColumns.flatMap((column) => {
    if (column.column_name === '*' && !column.column_alias && !column.is_window_function && !column.column_aggregate) {
      const source = sourceTables.find((table) => table.id === column.table_id);
      const definedColumns = (table?: QueryTableType) => (table?.columns || [])
        .filter((item) => item.column_name && item.column_name !== '*')
        .sort((a, b) => a.ordinal_position - b.ordinal_position);
      const using = cte.query?.joins.find((join) => join.usingColumns?.length)?.usingColumns;
      const [left, right] = sourceTables;
      const merged = !source && column.unqualifiedProjection && using && sourceTables.length === 2
        ? [
          ...using.flatMap((name) => definedColumns(left).filter((item) => item.column_name === name)),
          ...[...definedColumns(left), ...definedColumns(right)].filter((item) => !using.includes(item.column_name)),
        ]
        : [];
      const sourceColumns = source ? definedColumns(source) : merged;
      if (requireWildcardColumns && !sourceColumns.length) {
        const reference = column.table_alias || column.table_name;
        throw new Error(`Cannot resolve columns for ${reference ? `${reference}.*` : '*'} in CTE "${cte.name}".`);
      }
      return sourceColumns
        .map((item) => ({
          name: item.column_name,
          dataType: item.data_type,
        }));
    }

    const name =
      column.column_alias ||
      (column.is_window_function
        ? `${column.window_function_name?.toLowerCase() || 'row_number'}${column.preserveWindowOutputName ? '' : '_result'}`
        : '') ||
      inferredColumnName(column);
    return [{ name, dataType: column.data_type }];
  });

  if (cte.columnAliases && cte.columnAliases.length > outputs.length) {
    throw new Error(`CTE "${cte.name}" declares more names than it returns.`);
  }
  const names = outputs.map(({ name, dataType }, index) => ({
    name: cte.columnAliases?.[index] || name, dataType,
  }));
  if (cte.search) names.push({ name: cte.search.output, dataType: cte.search.order === 'DEPTH' ? 'record[]' : 'record' });
  if (cte.cycle) {
    names.push({ name: cte.cycle.mark, dataType: cte.cycle.markValues ? '' : 'boolean' });
    names.push({ name: cte.cycle.path, dataType: 'record[]' });
  }
  if ([cte.search?.output, cte.cycle?.mark, cte.cycle?.path].filter(Boolean).some((name) =>
    names.filter((item) => item.name === name).length > 1)) {
    throw new Error('SEARCH or CYCLE output names must be unique in the recursive CTE.');
  }
  const columns: QueryColumnType[] = names.map(({ name: exposedName, dataType }, index) => {
    return createEmptyColumn({
      column_name: exposedName,
      column_name_original: exposedName,
      data_type: dataType,
      ordinal_position: index + 1,
      table_name: cte.name,
      table_schema: '',
      table_alias: '',
      table_id: tableId,
    });
  });

  return {
    id: tableId,
    table_name: cte.name,
    table_schema: '',
    table_type: 'CTE',
    table_alias: '',
    selectIndex: 0,
    columns,
  };
};

const asIdentifier = (token: string) => token.startsWith('"')
  ? token.slice(1, -1).replace(/""/g, '"')
  : token.toLowerCase();

const isIdentifierToken = (token: string) =>
  /^"(?:[^"]|"")*"$/.test(token) || /^[a-z_][\w$]*$/i.test(token);

const referencesColumn = (sql: string, column: string, table: string): boolean => {
  let tokens: SqlToken[];
  try {
    tokens = sqlTokens(sql);
  } catch {
    // An uncertain lexical match must not create a blocking dependency warning.
    return false;
  }
  return tokens.some(({ text }, index) =>
    isIdentifierToken(text) && asIdentifier(text) === column &&
    tokens[index + 1]?.text !== '(' && tokens[index + 1]?.text !== '.' &&
    (tokens[index - 1]?.text !== '.' || asIdentifier(tokens[index - 2]?.text || '') === table),
  );
};

const refreshDependentQuery = (
  query: QueryType,
  replacements: ReadonlyMap<string, CTEType>,
  warnings: string[],
): QueryType => {
  if (!replacements.size) return query;

  const visibleReplacements = new Map(replacements);
  const ctes = query.ctes?.map((cte) => {
    const refreshed = { ...cte, query: refreshDependentQuery(cte.query, visibleReplacements, warnings) };
    visibleReplacements.set(cte.name, refreshed);
    return refreshed;
  });
  const refreshedTables = new Map<number, QueryTableType>();
  const tables = (query.tables || []).map((table) => {
    const replacement = table.table_type === 'CTE' && visibleReplacements.get(table.table_name);
    if (!replacement) return table;

    const newColumns = createCteTable(replacement).columns;
    const aliases = table.table_alias_columns || [];
    if (aliases.length > newColumns.length) {
      throw new Error(`CTE "${table.table_name}" no longer supplies enough columns for table alias "${table.table_alias}".`);
    }
    const columns = newColumns.map((column, index) => {
      const name = aliases[index] || column.column_name;
      return {
        ...column,
        id: index + 1,
        column_name: name,
        column_name_original: name,
        table_id: table.id,
        table_alias: table.table_alias,
      };
    });

    const name = table.table_alias || table.table_name;
    (table.columns || []).forEach(({ column_name: oldName }) => {
      if (oldName === '*' || columns.some((column) => column.column_name === oldName)) return;
      const usedByColumn = (query.columns || []).some((column) => {
        if (column.table_id === table.id && column.column_name_original === oldName) return true;
        const expressions = [
          column.column_name === column.column_name_original ? '' : column.column_name,
          column.column_filter,
          column.column_value,
          ...(column.column_filters || []).map((filter) => filter.filter),
          column.column_aggregate_arguments,
          column.aggregate_filter,
          column.window_function_arguments,
          column.window_partition_by,
          column.window_order_by,
          ...(column.column_conditions || []),
        ];
        return expressions.some((expression) => expression && referencesColumn(expression, oldName, name));
      });
      const usedByJoin = (query.joins || []).some((join) => (join.conditions || []).some((condition) =>
        (condition.main_table.id === table.id && condition.main_column === oldName) ||
        (condition.secondary_table.id === table.id && condition.secondary_column === oldName),
      ));
      const usedBySource = (query.using || []).some((item) => item.main_table.id === table.id &&
        item.conditions.some((condition) => condition.main_column === oldName));
      if (usedByColumn || usedByJoin || usedBySource) {
        warnings.push(`Column "${oldName}" from CTE "${table.table_name}" is still used in "${query.queryName}".`);
      }
    });
    const refreshed = { ...table, columns };
    refreshedTables.set(table.id, refreshed);
    return refreshed;
  });

  return {
    ...query,
    ctes,
    tables,
    columns: (query.columns || []).map((column) => {
      const source = refreshedTables.get(column.table_id)?.columns.find(
        (entry) => entry.column_name === column.column_name_original,
      );
      return source ? { ...column, data_type: source.data_type, ordinal_position: source.ordinal_position } : column;
    }),
    joins: (query.joins || []).map((join) => ({
      ...join,
      main_table: refreshedTables.get(join.main_table.id) || join.main_table,
      conditions: join.conditions.map((condition) => ({
        ...condition,
        main_table: refreshedTables.get(condition.main_table.id) || condition.main_table,
        secondary_table: refreshedTables.get(condition.secondary_table.id) || condition.secondary_table,
      })),
    })),
    using: (query.using || []).map((item) => ({
      ...item, main_table: refreshedTables.get(item.main_table.id) || item.main_table,
    })),
    sets: (query.sets || []).map((set) => set.query
      ? { ...set, query: refreshDependentQuery(set.query, visibleReplacements, warnings) }
      : set),
  };
};

export const refreshCteDependencies = (ctes: CTEType[], main: QueryType | null | undefined) => {
  const warnings: string[] = [];
  const replacements = new Map<string, CTEType>();
  const updatedCtes = ctes.map((cte) => {
    const self = cte.recursive
      ? new Map([[cte.name, { ...cte, search: undefined, cycle: undefined }]])
      : new Map<string, CTEType>();
    const selfRefreshed = refreshDependentQuery(cte.query, self, warnings);
    const refreshedQuery = refreshDependentQuery(selfRefreshed, replacements, warnings);
    const refreshed = { ...cte, query: refreshedQuery };
    replacements.set(cte.name, refreshed);
    return refreshed;
  });
  const mainQueryBackup = main && refreshDependentQuery(main, replacements, warnings);
  return { ctes: updatedCtes, mainQueryBackup, warnings: Array.from(new Set(warnings)) };
};

export const validateCteDependencies = (ctes: CTEType[], main: QueryType | null | undefined): string | null => {
  return refreshCteDependencies(ctes, main).warnings[0] || null;
};

export const getActiveCteDependencyError = (state: QueryType): string | null => {
  if (!state.activeTab || state.activeTab === 'main') {
    return validateCteDependencies(state.ctes || [], state);
  }
  const activeCte = state.ctes?.find((cte) => cte.id === state.activeTab || cte.name === state.activeTab);
  if (!activeCte) return null;
  const activeQuery: QueryType = {
    ...activeCte.query,
    ...state,
    id: activeCte.query.id,
    queryName: activeCte.name,
    ctes: activeCte.query.ctes || [],
    activeTab: 'main',
    mainQueryBackup: null,
  };
  const ctes = (state.ctes || []).map((cte) => cte.id === activeCte.id
    ? { ...cte, query: activeQuery }
    : cte);
  return validateCteDependencies(ctes, state.mainQueryBackup);
};

export const replaceCteAndRefreshDependents = (
  ctes: CTEType[],
  replacement: CTEType,
  main: QueryType | null | undefined,
) => {
  const replacedCtes = ctes.map((cte) => cte.id === replacement.id ? replacement : cte);
  const refreshed = refreshCteDependencies(replacedCtes, main);
  if (refreshed.warnings.length) throw new Error(refreshed.warnings.join(' '));
  return {
    ctes: refreshed.ctes,
    mainQueryBackup: refreshed.mainQueryBackup,
  };
};
