import { AST, Select } from 'node-sql-parser';
import { DatabaseColumnType, DatabaseConstraintType, DatabaseTableType } from '../types/databaseTypes';
import { CTEType, JoinConditionType, JoinType, QueryColumnType, QueryTableType, QueryType } from '../types/queryTypes';
import { createEmptyColumn } from './columnUtils';
import { createCteTable } from './cteTableUtils';

export interface SqlCanvasMetadata {
  tables: DatabaseTableType[];
  columns: DatabaseColumnType[];
  constraints: DatabaseConstraintType[];
}

type AstRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is AstRecord => typeof value === 'object' && value !== null;
const readRecord = (value: unknown): AstRecord | null => (isRecord(value) ? value : null);
const readString = (value: unknown): string => (typeof value === 'string' ? value : '');
const quoteIdentifier = (value: string) => `"${value.replace(/"/g, '""')}"`;

const readColumnName = (value: unknown): string => {
  if (typeof value === 'string') {
    return value;
  }
  const expression = readRecord(value)?.expr;
  return readString(readRecord(expression)?.value);
};

const readFunctionName = (expression: AstRecord | null): string => {
  const name = expression?.name;
  if (typeof name === 'string') {
    return name;
  }
  const nameParts = readRecord(name)?.name;
  return Array.isArray(nameParts) ? readString(readRecord(nameParts[0])?.value) : '';
};

const unwrapExpression = (value: unknown): AstRecord | null => {
  const record = readRecord(value);
  if (record?.type === 'expr') {
    return readRecord(record.expr);
  }
  return record;
};

const renderExpression = (value: unknown, tables: QueryTableType[]): string => {
  if (Array.isArray(value)) {
    return `(${value.map((item) => renderExpression(item, tables)).join(', ')})`;
  }

  const expression = unwrapExpression(value);
  if (!expression) {
    return '';
  }

  switch (expression.type) {
    case 'column_ref':
      return readColumnName(expression.column);
    case 'star':
      return '*';
    case 'number':
      return String(expression.value);
    case 'single_quote_string':
    case 'string':
      return `'${readString(expression.value).replace(/'/g, "''")}'`;
    case 'null':
      return 'NULL';
    case 'bool':
      return expression.value ? 'TRUE' : 'FALSE';
    case 'expr_list': {
      const values = Array.isArray(expression.value) ? expression.value : [];
      return `(${values.map((item) => renderExpression(item, tables)).join(', ')})`;
    }
    case 'binary_expr':
      return `${renderExpression(expression.left, tables)} ${readString(expression.operator)} ${renderExpression(
        expression.right,
        tables,
      )}`;
    case 'unary_expr':
      return `${readString(expression.operator)}${renderExpression(expression.expr, tables)}`;
    case 'aggr_func':
    case 'function': {
      const args = readRecord(expression.args);
      const argumentExpressions =
        args?.type === 'expr_list' && Array.isArray(args.value) ? args.value : args?.expr ? [args.expr] : [];
      const functionName = readFunctionName(expression);
      return `${functionName}(${argumentExpressions.map((argument) => renderExpression(argument, tables)).join(', ')})`;
    }
    case 'case': {
      const parts = ['CASE'];
      if (expression.expr) parts.push(renderExpression(expression.expr, tables));
      const clauses = Array.isArray(expression.args) ? expression.args : [];
      clauses.forEach((clauseValue) => {
        const clause = readRecord(clauseValue);
        if (clause?.type === 'when') {
          parts.push(`WHEN ${renderExpression(clause.cond, tables)} THEN ${renderExpression(clause.result, tables)}`);
        }
      });
      if (expression.else) parts.push(`ELSE ${renderExpression(expression.else, tables)}`);
      return `${parts.join(' ')} END`;
    }
    default:
      return '';
  }
};

const readColumnReference = (value: unknown): { table: string; column: string } | null => {
  const expression = unwrapExpression(value);
  if (expression?.type !== 'column_ref') {
    return null;
  }

  return {
    table: readString(expression.table) || readString(readRecord(expression.table)?.value),
    column: readColumnName(expression.column),
  };
};

const sqlForColumnReference = (value: unknown, tables: QueryTableType[]): string => {
  const reference = readColumnReference(value);
  if (!reference) {
    return '';
  }
  const matches = reference.table
    ? tables.filter((item) => (item.table_alias || item.table_name) === reference.table)
    : tables.filter((item) => item.columns.some((column) => column.column_name === reference.column));
  const table = matches.length === 1 ? matches[0] : !reference.table && tables.length === 1 ? tables[0] : undefined;
  const tableReference = table?.table_alias || table?.table_name || reference.table;
  return tableReference
    ? `${quoteIdentifier(tableReference)}.${quoteIdentifier(reference.column)}`
    : quoteIdentifier(reference.column);
};

const readNamedWindows = (select: Select): Map<string, AstRecord> => {
  const definitions = readRecord(select.window)?.expr;
  return new Map(
    (Array.isArray(definitions) ? definitions : []).flatMap((definition) => {
      const name = readString(readRecord(definition)?.name).toLowerCase();
      const specification = readRecord(readRecord(definition)?.as_window_specification);
      return name && specification ? [[name, specification] as const] : [];
    }),
  );
};

const resolveWindowSpecification = (expression: AstRecord | null, windows: Map<string, AstRecord>) => {
  const over = readRecord(expression?.over)?.as_window_specification;
  const name = readString(over);
  const wrapper = name ? windows.get(name.toLowerCase()) : readRecord(over);
  if (name && !wrapper) {
    throw new Error(`The window "${name}" is not defined in this SELECT.`);
  }
  const specification = readRecord(wrapper?.window_specification);
  if (specification?.name) {
    throw new Error('Window inheritance is not supported for canvas import.');
  }
  return specification;
};

const formatSqlOperand = (value: unknown, tables: QueryTableType[]): string => {
  if (Array.isArray(value)) {
    return renderExpression(value, tables);
  }

  const expression = unwrapExpression(value);
  if (!expression) {
    throw new Error('The WHERE clause contains an unsupported value.');
  }
  if (expression.type === 'column_ref') {
    return sqlForColumnReference(expression, tables);
  }
  if (expression.type === 'number') {
    return String(expression.value);
  }
  if (expression.type === 'single_quote_string' || expression.type === 'string') {
    const stringValue = readString(expression.value);
    return `'${stringValue.replace(/'/g, "''")}'`;
  }
  if (expression.type === 'null') {
    return 'NULL';
  }
  if (expression.type === 'bool') {
    return expression.value ? 'TRUE' : 'FALSE';
  }
  if (expression.type === 'binary_expr') {
    const left = formatSqlOperand(expression.left, tables);
    const right = formatSqlOperand(expression.right, tables);
    return `${left} ${readString(expression.operator)} ${right}`;
  }
  if (expression.type === 'unary_expr') {
    return `${readString(expression.operator)}${formatSqlOperand(expression.expr, tables)}`;
  }
  const renderedExpression = renderExpression(value, tables);
  if (renderedExpression) {
    return renderedExpression;
  }
  throw new Error(`The WHERE clause contains an unsupported ${readString(expression.type) || 'value'} expression.`);
};

const applyWhereConditions = (
  where: unknown,
  columns: QueryColumnType[],
  tables: QueryTableType[],
  metadata: SqlCanvasMetadata,
  isHaving = false,
): QueryColumnType[] => {
  if (!where) {
    return columns;
  }

  const result = [...columns];
  const applyCondition = (condition: AstRecord, rowIndex: number) => {
    const leftExpression = unwrapExpression(condition.left);
    const aggregateName = isHaving ? readString(leftExpression?.name).toUpperCase() : '';
    const aggregateArgs = readRecord(leftExpression?.args);
    const leftReference = readColumnReference(isHaving && aggregateName ? aggregateArgs?.expr : condition.left);
    const rawLeftExpression = renderExpression(condition.left, tables);
    const leftColumnName = leftReference?.column || readColumnName(leftExpression?.column) || rawLeftExpression;
    if (!leftColumnName) {
      throw new Error(`The ${isHaving ? 'HAVING' : 'WHERE'} condition left side must resolve to a column.`);
    }
    let target = result.find((column) => {
      const matchesColumn =
        column.column_name === leftColumnName || (isHaving && column.column_alias === leftColumnName);
      const matchesAggregate = !isHaving || !aggregateName || column.column_aggregate === aggregateName;
      const matchesRawAggregate = Boolean(
        aggregateName && column.column_name.toUpperCase() === rawLeftExpression.toUpperCase(),
      );
      const matchesTable =
        !leftReference?.table ||
        column.table_alias === leftReference.table ||
        column.table_name === leftReference.table;
      return matchesColumn && (matchesAggregate || matchesRawAggregate) && matchesTable;
    });

    if (!target) {
      target = mapSelectExpression(condition.left, null, tables, result.length + 1, metadata);
      target.display_in_query = false;
      if (isHaving && aggregateName && target.column_aggregate === '') {
        target.column_aggregate = aggregateName;
      }
      result.push(target);
    }

    const operator = readString(condition.operator).toUpperCase();
    const operand = formatSqlOperand(condition.right, tables);
    const conditionText = `${operator} ${operand}`;
    target.column_conditions = [...target.column_conditions];
    const existing = target.column_conditions[rowIndex];
    target.column_conditions[rowIndex] = existing ? `${existing} AND ${conditionText}` : conditionText;
  };

  const toDisjunctiveRows = (node: unknown): AstRecord[][] => {
    const condition = readRecord(node);
    if (!condition) {
      throw new Error('The WHERE clause contains an unsupported condition.');
    }
    const operator = readString(condition.operator).toUpperCase();
    if (condition.type === 'binary_expr' && (operator === 'AND' || operator === 'OR')) {
      const leftRows = toDisjunctiveRows(condition.left);
      const rightRows = toDisjunctiveRows(condition.right);
      return operator === 'OR'
        ? [...leftRows, ...rightRows]
        : leftRows.flatMap((leftRow) => rightRows.map((rightRow) => [...leftRow, ...rightRow]));
    }
    if (condition.type !== 'binary_expr') {
      throw new Error('Only binary WHERE conditions can be mapped to the canvas.');
    }
    return [[condition]];
  };

  toDisjunctiveRows(where).forEach((row, rowIndex) => row.forEach((condition) => applyCondition(condition, rowIndex)));
  if (isHaving) {
    result.forEach((column) => {
      while (
        column.column_conditions.length > 1 &&
        column.column_conditions[column.column_conditions.length - 1] === ''
      ) {
        column.column_conditions.pop();
      }
    });
  }
  return result;
};

const mapSelectExpression = (
  expressionInput: unknown,
  aliasInput: unknown,
  tables: QueryTableType[],
  id: number,
  metadata: SqlCanvasMetadata,
  forcedTable?: QueryTableType,
  namedWindows = new Map<string, AstRecord>(),
): QueryColumnType => {
  const expression = unwrapExpression(expressionInput);
  const alias = readString(aliasInput);
  const windowFunction = expression?.type === 'window_func' || Boolean(expression?.over);
  const aggregateFunction = expression?.type === 'aggr_func' && !windowFunction;
  const functionName = readFunctionName(expression).toUpperCase();
  const args = readRecord(expression?.args);
  const argumentExpressions =
    args?.type === 'expr_list' && Array.isArray(args.value) ? args.value : args?.expr ? [args.expr] : [];
  const argumentReference = readColumnReference(argumentExpressions[0]);
  const directReference = readColumnReference(expression);
  const reference = directReference || argumentReference;
  const expressionType = readString(expression?.type);
  const selectLiteral = ['number', 'single_quote_string', 'string', 'null', 'bool'].includes(expressionType)
    ? renderExpression(expressionInput, tables)
    : undefined;
  const aggregateStar =
    aggregateFunction &&
    argumentExpressions[0] &&
    readRecord(unwrapExpression(argumentExpressions[0]))?.type === 'star';
  const rawExpression =
    aggregateStar ||
    expressionType === 'function' ||
    expressionType === 'binary_expr' ||
    expressionType === 'unary_expr' ||
    expressionType === 'case'
      ? renderExpression(expressionInput, tables)
      : '';
  const columnName = selectLiteral ?? (rawExpression || reference?.column || '*');
  const table =
    forcedTable ||
    (reference
      ? reference.table
        ? tables.find((item) => item.table_alias === reference.table || item.table_name === reference.table)
        : tables.find((item) => item.columns.some((column) => column.column_name === columnName)) ||
          (tables.length === 1 ? tables[0] : undefined)
      : undefined);
  const databaseColumn = table
    ? metadata.columns.find(
        (column) =>
          column.table_name === table.table_name &&
          column.table_schema === table.table_schema &&
          column.column_name === columnName,
      )
    : undefined;
  const constraints = table
    ? metadata.constraints
        .filter(
          (constraint) =>
            constraint.table_name === table.table_name &&
            constraint.table_schema === table.table_schema &&
            constraint.column_name === columnName,
        )
        .map((constraint) => ({
          column_name: constraint.column_name,
          constraint_name: constraint.constraint_name,
          constraint_type: constraint.constraint_type,
          foreign_column_name: constraint.foreign_column_name || null,
          foreign_table_name: constraint.foreign_table_name || null,
          foreign_table_schema: constraint.foreign_table_schema || null,
          table_name: constraint.table_name,
          table_schema: constraint.table_schema,
        }))
    : [];

  const mapped = createEmptyColumn({
    id,
    column_name: columnName,
    column_name_original: selectLiteral !== undefined || rawExpression ? reference?.column || '' : columnName,
    column_alias: alias,
    table_name: table?.table_name || reference?.table || '',
    table_schema: table?.table_schema || '',
    table_alias: table?.table_alias || '',
    table_id: table?.id || 0,
    data_type: databaseColumn?.data_type || '',
    ordinal_position: databaseColumn?.ordinal_position || 0,
    constraints,
    display_in_query: true,
    column_aggregate: aggregateFunction ? functionName : '',
    is_window_function: windowFunction,
    window_function_name: windowFunction ? functionName : '',
  });
  if (selectLiteral !== undefined) mapped.selectLiteral = selectLiteral;

  if (windowFunction) {
    mapped.window_function_arguments = argumentExpressions
      .map((argument) => formatSqlOperand(argument, tables))
      .join(', ');
    const specification = resolveWindowSpecification(expression, namedWindows);
    const partitionByValue = specification?.partitionby;
    const orderByValue = specification?.orderby;
    const partitionBy = Array.isArray(partitionByValue) ? partitionByValue : [];
    const orderBy = Array.isArray(orderByValue) ? orderByValue : [];
    const frameClause = readRecord(specification?.window_frame_clause);
    if (readString(frameClause?.operator).toUpperCase() === 'BETWEEN') {
      const frameUnit = readString(readRecord(frameClause?.left)?.value).toUpperCase();
      const frameBounds = readRecord(frameClause?.right);
      const frameBoundsValue = frameBounds?.value;
      const bounds = Array.isArray(frameBoundsValue) ? frameBoundsValue : [];
      const formattedBounds = bounds.map((bound) => readString(readRecord(bound)?.value).toUpperCase());
      if (['ROWS', 'RANGE'].includes(frameUnit) && formattedBounds.length === 2 && formattedBounds.every(Boolean)) {
        mapped.window_frame = `${frameUnit} BETWEEN ${formattedBounds.join(' AND ')}`;
      }
    }
    if (frameClause && !mapped.window_frame) {
      throw new Error('This window frame is not supported for canvas import.');
    }
    mapped.window_partition_by = partitionBy
      .map((partition) => {
        const record = readRecord(partition);
        const expressions = record?.expr;
        const exprs = Array.isArray(expressions) ? expressions : expressions ? [expressions] : [];
        const references = exprs.map((item) => sqlForColumnReference(item, tables));
        if (!references.length || references.some((item) => !item)) {
          throw new Error('Only column references are supported in window PARTITION BY.');
        }
        return references.join(', ');
      })
      .filter(Boolean)
      .join(', ');
    const firstOrder = readRecord(orderBy[0]);
    const orderReference = sqlForColumnReference(firstOrder?.expr, tables);
    const orderDirection = readString(firstOrder?.type).toUpperCase();
    if (orderBy.length > 1 || firstOrder?.nulls ||
        (orderBy.length && (!orderReference || (orderDirection && !['ASC', 'DESC'].includes(orderDirection))))) {
      throw new Error('Only one window ORDER BY column without NULLS or USING is supported for canvas import.');
    }
    mapped.window_order_by = orderReference ? `${orderReference} ${orderDirection || 'ASC'}` : '';
  }

  return mapped;
};

// The PostgreSQL parser can read an unaliased CROSS as the preceding table's
// alias, leaving a conditionless INNER JOIN on the next table.
const parserSplitCrossJoin = (sources: (AstRecord | null)[], index: number): boolean => {
  const source = sources[index];
  return index > 0 &&
    readString(sources[index - 1]?.as).toUpperCase() === 'CROSS' &&
    readString(source?.join).toUpperCase() === 'INNER JOIN' && !source?.on && !source?.using;
};

const mapFromTables = (
  select: Select,
  metadata: SqlCanvasMetadata,
  knownCtes: CTEType[],
): { tables: QueryTableType[]; joins: JoinType[] } => {
  const fromItems = Array.isArray(select.from) ? select.from : select.from ? [select.from] : [];
  const sources = fromItems.map(readRecord);
  const tables: QueryTableType[] = [];
  const joins: JoinType[] = [];

  fromItems.forEach((item, index) => {
    const fromRecord = readRecord(item);
    const tableName = readString(fromRecord?.table);
    if (!tableName) {
      return;
    }
    const tableSchema = readString(fromRecord?.db);
    const alias = parserSplitCrossJoin(sources, index + 1) ? '' : readString(fromRecord?.as);
    const cte = tableSchema ? undefined : knownCtes.find((itemCte) => itemCte.name === tableName);
    const databaseTable = metadata.tables.find(
      (databaseItem) =>
        databaseItem.table_name === tableName && (!tableSchema || databaseItem.table_schema === tableSchema),
    );
    const tableId = index + 1;
    const tableColumns = cte
      ? createCteTable(cte).columns.map((column, columnIndex) => ({
          ...column,
          id: columnIndex + 1,
          table_id: tableId,
          table_alias: alias,
        }))
      : metadata.columns
          .filter(
            (column) =>
              column.table_name === tableName &&
              (!tableSchema || column.table_schema === tableSchema) &&
              (!databaseTable || column.table_schema === databaseTable.table_schema),
          )
          .map((column, columnIndex) =>
            createEmptyColumn({
              id: columnIndex + 1,
              column_name: column.column_name,
              column_name_original: column.column_name,
              table_name: tableName,
              table_schema: column.table_schema,
              table_alias: alias,
              table_id: tableId,
              data_type: column.data_type,
              ordinal_position: column.ordinal_position,
              constraints: metadata.constraints
                .filter(
                  (constraint) =>
                    constraint.table_name === tableName &&
                    constraint.table_schema === column.table_schema &&
                    constraint.column_name === column.column_name,
                )
                .map((constraint) => ({
                  column_name: constraint.column_name,
                  constraint_name: constraint.constraint_name,
                  constraint_type: constraint.constraint_type,
                  foreign_column_name: constraint.foreign_column_name || null,
                  foreign_table_name: constraint.foreign_table_name || null,
                  foreign_table_schema: constraint.foreign_table_schema || null,
                  table_name: constraint.table_name,
                  table_schema: constraint.table_schema,
                })),
            }),
          );
    tables.push({
      id: tableId,
      table_name: tableName,
      table_schema: cte ? '' : tableSchema || databaseTable?.table_schema || '',
      table_type: cte ? 'CTE' : databaseTable?.table_type || 'BASE TABLE',
      table_alias: alias,
      selectIndex: index,
      columns: tableColumns,
    });

    const joinType = readString(fromRecord?.join);
    const isCrossJoin = joinType.toUpperCase() === 'CROSS JOIN' || parserSplitCrossJoin(sources, index);
    if (joinType && tables.length > 1) {
      const on = readRecord(fromRecord?.on);
      const using = fromRecord?.using;
      const usingColumns = Array.isArray(using) ? using.map((column) => readString(readRecord(column)?.value)) : [];
      const [leftTable, rightTable] = tables;
      const conditions: JoinConditionType[] = [];
      const appendCondition = (condition: AstRecord | null) => {
        if (!condition) return;
        if (condition.type === 'binary_expr' && readString(condition.operator).toUpperCase() === 'AND') {
          appendCondition(readRecord(condition.left));
          appendCondition(readRecord(condition.right));
          return;
        }
        if (condition.type !== 'binary_expr' || readString(condition.operator) !== '=') {
          throw new Error('Only column equality conditions joined by AND are supported in JOIN ON.');
        }
        const left = readColumnReference(condition.left);
        const right = readColumnReference(condition.right);
        if (!left || !right) throw new Error('Both sides of a JOIN ON comparison must be columns.');
        const leftTable = tables.find((table) => table.table_alias === left.table || table.table_name === left.table);
        const rightTable = tables.find(
          (table) => table.table_alias === right.table || table.table_name === right.table,
        );
        if (!leftTable || !rightTable) throw new Error('Cannot identify the tables in JOIN ON.');
        conditions.push({
          id: conditions.length,
          main_column: left.column,
          main_table: leftTable,
          secondary_column: right.column,
          secondary_table: rightTable,
        });
      };
      if (using) {
        if (fromItems.length !== 2 || usingColumns.length === 0 || usingColumns.some((name) => !name) ||
            new Set(usingColumns).size !== usingColumns.length) {
          throw new Error('JOIN USING requires two tables and a supported column list for canvas import.');
        }
        usingColumns.forEach((name, id) => {
          if (![leftTable, rightTable].every((table) => table.columns.some((column) => column.column_name === name))) {
            throw new Error(`Cannot resolve JOIN USING column "${name}" on both tables.`);
          }
          conditions.push({
            id, main_table: leftTable, main_column: name, secondary_table: rightTable, secondary_column: name,
          });
        });
      } else if (!isCrossJoin && on) {
        appendCondition(on);
      } else if (!isCrossJoin) {
        throw new Error('The JOIN is missing a supported ON or USING condition.');
      }
      joins.push({
        id: joins.length,
        type: isCrossJoin
          ? 'cross'
          : joinType.toUpperCase().startsWith('FULL')
            ? 'outer'
            : joinType.toLowerCase().replace(/\s+(?:outer\s+)?join$/, ''),
        color: '#5b8def',
        main_table: conditions[0]?.main_table || (isCrossJoin ? tables[tables.length - 1] : tables[tables.length - 2]),
        conditions,
        ...(usingColumns.length ? { usingColumns } : {}),
      });
    }
  });

  return { tables, joins };
};

const isSelect = (ast: AST): ast is Select => ast.type === 'select';
const isSelectAst = (ast: unknown): ast is Select =>
  isRecord(ast) && ast.type === 'select' && Array.isArray(ast.columns);

export const normalizeSqlForCanvas = (sql: string): string => {
  const normalized = sql.replace(/\bFETCH\s+(?:FIRST|NEXT)\s+(\d+)\s+ROWS?\s+ONLY\b/gi, 'LIMIT $1');
  if (/\bFETCH\b/i.test(normalized)) {
    throw new Error('FETCH clauses other than FETCH FIRST/NEXT ... ROWS ONLY are not supported for canvas import.');
  }
  return normalized;
};

const mapSelect = (
  select: Select,
  template: QueryType,
  metadata: SqlCanvasMetadata,
  id: number,
  queryName: string,
  inheritedCtes: CTEType[] = [],
): QueryType => {
  const definitions = select.with || [];
  if (definitions.some((cte) => readRecord(cte)?.recursive === true)) {
    throw new Error('Recursive CTEs (WITH RECURSIVE) are not supported for canvas import.');
  }

  const ctes: CTEType[] = [];
  definitions.forEach((cte, index) => {
    const cteName = cte.name.value;
    const cteStatement = readRecord(cte.stmt);
    const nestedAstCandidate = cteStatement?.ast;
    const nestedAst = isSelectAst(nestedAstCandidate) ? nestedAstCandidate : cte.stmt;
    if (!isSelectAst(nestedAst)) {
      throw new Error(`The CTE "${cteName}" does not contain a supported SELECT query.`);
    }
    const hasWildcard = nestedAst.columns.some(
      (column) => readColumnReference(readRecord(column)?.expr)?.column === '*',
    );
    if (hasWildcard) {
      const sources = Array.isArray(nestedAst.from) ? nestedAst.from : nestedAst.from ? [nestedAst.from] : [];
      const unsupportedSource = sources.some((source) => {
        const record = readRecord(source);
        return (
          !readString(record?.table) || Boolean(record?.using) || readString(record?.as).toUpperCase() === 'NATURAL'
        );
      });
      if (unsupportedSource || readRecord(cte)?.columns) {
        throw new Error(`Cannot resolve wildcard columns in CTE "${cteName}" for this FROM clause or column list.`);
      }
    }
    const nested = mapSelect(nestedAst, template, metadata, -1, cteName, [...ctes, ...inheritedCtes]);
    const mappedCte = {
      id: `cte-${index + 1}-${cteName}`,
      name: cteName,
      query: nested,
    };
    if (hasWildcard) {
      const { columns } = createCteTable(mappedCte, true);
      if (new Set(columns.map((column) => column.column_name)).size !== columns.length) {
        throw new Error(`CTE "${cteName}" has duplicate output column names after expanding its wildcard.`);
      }
    }
    ctes.push(mappedCte);
  });
  const availableCtes = [...ctes, ...inheritedCtes];
  const { tables, joins } = mapFromTables(select, metadata, availableCtes);
  const namedWindows = readNamedWindows(select);
  const usingKeys = new Set(joins.flatMap((join) => join.usingColumns || []));
  const isMergedReference = (reference: ReturnType<typeof readColumnReference>) =>
    Boolean(reference && !reference.table && usingKeys.has(reference.column));
  const hasMergedReference = (expression: unknown): boolean => {
    if (isMergedReference(readColumnReference(expression))) return true;
    const record = readRecord(expression);
    return record !== null && Object.values(record).some(hasMergedReference);
  };
  if (usingKeys.size && [
    select.where, select.having, select.groupby, select.orderby, select.distinct, select.window,
  ].some(hasMergedReference)) {
    throw new Error('Merged JOIN USING columns are currently supported only as direct SELECT columns.');
  }
  const selectedColumns = select.columns
    .flatMap((column, index) => {
      const record = readRecord(column);
      const reference = readColumnReference(record?.expr);
      if (usingKeys.size && reference && !reference.table &&
          (reference.column === '*' || isMergedReference(reference))) {
        return [createEmptyColumn({
          id: index + 1,
          column_name: reference.column,
          column_name_original: reference.column,
          column_alias: readString(record?.as),
          unqualifiedProjection: true,
        })];
      }
      if (usingKeys.size && hasMergedReference(record?.expr)) {
        throw new Error('Merged JOIN USING columns are currently supported only as direct SELECT columns.');
      }
      if (reference?.column === '*' && !reference.table && tables.length > 1) {
        return tables.map((table, tableIndex) =>
          mapSelectExpression(record?.expr, record?.as, tables, index + tableIndex + 1, metadata, table, namedWindows),
        );
      }
      return [mapSelectExpression(record?.expr, record?.as, tables, index + 1, metadata, undefined, namedWindows)];
    })
    .filter((column) => column.column_name !== '')
    .map((column, index) => ({ ...column, id: index + 1 }));
  const columnsBeforeConditions = [...selectedColumns];
  const findExpressionColumn = (expressionInput: unknown): QueryColumnType | undefined => {
    const expression = unwrapExpression(expressionInput);
    const reference = readColumnReference(expressionInput);
    const renderedExpression = renderExpression(expressionInput, tables);
    return columnsBeforeConditions.find((column) => {
      if (column.column_alias && reference?.column === column.column_alias) return true;
      if (renderedExpression && column.column_name === renderedExpression) return true;
      return Boolean(
        reference &&
          column.column_name === reference.column &&
          (!reference.table || column.table_alias === reference.table || column.table_name === reference.table) &&
          (!readString(expression?.type) ||
            readString(expression?.type) === 'column_ref' ||
            column.column_aggregate === readFunctionName(expression).toUpperCase()),
      );
    });
  };
  const ensureExpressionColumn = (expression: unknown): QueryColumnType => {
    const existing = findExpressionColumn(expression);
    if (existing) return existing;
    const mapped = mapSelectExpression(expression, null, tables, columnsBeforeConditions.length + 1, metadata);
    mapped.display_in_query = false;
    columnsBeforeConditions.push(mapped);
    return mapped;
  };

  const distinct = readRecord(select.distinct);
  const distinctOn = distinct?.type === 'DISTINCT ON' || Array.isArray(distinct?.columns);
  if (distinctOn) {
    const distinctColumns = distinct && Array.isArray(distinct.columns) ? distinct.columns : [];
    distinctColumns.forEach((distinctColumn) => {
      const record = readRecord(distinctColumn);
      ensureExpressionColumn(record?.expr || distinctColumn).column_distinct_on = true;
    });
  }

  const orderBy = Array.isArray(select.orderby) ? select.orderby : [];
  orderBy.forEach((orderItem, orderIndex) => {
    const item = readRecord(orderItem);
    const column = ensureExpressionColumn(item?.expr);
    column.column_order = true;
    column.column_order_dir = readString(item?.type).toUpperCase() !== 'DESC';
    column.column_order_nr = orderIndex + 1;
    column.column_nulls_position = readString(item?.nulls).toUpperCase();
  });

  const columns = applyWhereConditions(
    select.having,
    applyWhereConditions(select.where, columnsBeforeConditions, tables, metadata),
    tables,
    metadata,
    true,
  );
  const limit = readRecord(select.limit);
  const limitValues = limit && Array.isArray(limit.value) ? limit.value : [];
  const hasOffsetSeparator = readString(limit?.seperator).toLowerCase() === 'offset';
  const offsetOnly = hasOffsetSeparator && limitValues.length === 1;
  const limitExpression = readRecord(offsetOnly ? null : limitValues[0]);
  const offsetExpression = readRecord(
    readRecord(readRecord(select)?.offset) || (hasOffsetSeparator ? limitValues[offsetOnly ? 0 : 1] : null),
  );
  const parsedLimit = limitExpression?.type === 'number' ? Number(limitExpression.value) : null;
  const parsedOffset = offsetExpression?.type === 'number' ? Number(offsetExpression.value) : 0;
  if (
    (limitValues.length > 0 &&
      !offsetOnly &&
      (parsedLimit === null || !Number.isSafeInteger(parsedLimit) || parsedLimit < 0)) ||
    (offsetExpression && (!Number.isSafeInteger(parsedOffset) || parsedOffset < 0))
  ) {
    throw new Error('Only numeric LIMIT and OFFSET values are supported for canvas import.');
  }
  const query: QueryType = {
    ...template,
    id,
    queryName,
    queryType: 'SELECT',
    distinct: typeof select.distinct === 'boolean' ? select.distinct : distinctOn || distinct?.type === 'DISTINCT',
    offset: parsedOffset,
    limit: parsedLimit !== null,
    limitValue: parsedLimit ?? template.limitValue,
    activeTab: 'main',
    tables,
    columns,
    joins,
    ctes,
    where: [],
    mainQueryBackup: null,
    selectStateBackup: null,
    sets: [],
    using: [],
    lastTableId: tables.length,
    lastColumnId: columns.length,
    sql: '',
    result: null,
    error: null,
    querying: false,
  };
  const selectRecord = readRecord(select);
  const nextSelect = Object.entries(selectRecord || {}).find(([key]) => key === '_next')?.[1];
  if (nextSelect) {
    const setOperation = readString(selectRecord?.set_op).toLowerCase().replace(/\s+/g, '');
    const setType = ['union', 'unionall', 'intersect', 'intersectall', 'except', 'exceptall'].includes(setOperation)
      ? setOperation
      : '';
    if (!setType || !isSelectAst(nextSelect)) {
      throw new Error(`The ${readString(selectRecord?.set_op) || 'set'} operation is not supported for canvas import.`);
    }
    query.sets = [
      {
        id: 0,
        color: '#5b8def',
        type: setType,
        subqueryId: 0,
        subquerySql: 'AST',
        query: mapSelect(nextSelect as Select, template, metadata, -1, `${queryName} set`, availableCtes),
      },
    ];
  }
  return query;
};

export const mapSqlAstToQueryState = (
  ast: AST | AST[],
  template: QueryType,
  metadata: SqlCanvasMetadata,
): QueryType => {
  const statements = Array.isArray(ast) ? ast : [ast];
  if (statements.length !== 1 || !isSelect(statements[0])) {
    throw new Error('Only a single SELECT statement can currently be applied to the canvas.');
  }
  return mapSelect(statements[0], template, metadata, template.id, template.queryName);
};

// Check the parts of the parsed query that are most easily lost during mapping
// or generation, allowing harmless identifier qualification and explicit ASC.
export const assertCanvasImportPreserved = (input: AST | AST[], output: AST | AST[]): void => {
  const asSelect = (ast: unknown): Select | undefined => {
    const value = Array.isArray(ast) && ast.length === 1 ? ast[0] : ast;
    return isSelectAst(value) ? value : undefined;
  };
  const fail = (feature: string): never => {
    throw new Error(`Cannot apply SQL without changing ${feature}.`);
  };
  const expressionList = (select: Select) => select.columns.map((column) => unwrapExpression(readRecord(column)?.expr));
  const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
  const sourceSignature = (select: Select) => {
    const sources = Array.isArray(select.from) ? select.from : select.from ? [select.from] : [];
    const records = sources.map(readRecord);
    const comparisons = (node: unknown): string[] => {
      const expression = readRecord(node);
      if (!expression) return [];
      if (readString(expression.operator).toUpperCase() === 'AND') {
        return [...comparisons(expression.left), ...comparisons(expression.right)];
      }
      return [JSON.stringify([expression.operator, [readColumnReference(expression.left),
        readColumnReference(expression.right)].map((ref) => JSON.stringify(ref)).sort()])];
    };
    return records.map((record, index) => {
      const using = record?.using;
      return [
        record?.table,
        parserSplitCrossJoin(records, index + 1) ? null : record?.as ?? null,
        parserSplitCrossJoin(records, index) ? 'CROSS JOIN' :
          readString(record?.join).toUpperCase().replace(/^(LEFT|RIGHT) OUTER JOIN$/, '$1 JOIN'),
        Array.isArray(using) ? using.map((key) => readRecord(key)?.value) : null,
        comparisons(record?.on).sort(),
      ];
    });
  };
  const windowSignature = (select: Select) => expressionList(select)
    .filter((expression) => expression?.over || expression?.type === 'window_func')
    .map((expression) => {
      const specification = resolveWindowSpecification(expression, readNamedWindows(select));
      const partitionValue = specification?.partitionby;
      const orderValue = specification?.orderby;
      const partition = Array.isArray(partitionValue) ? partitionValue : [];
      const order = Array.isArray(orderValue) ? orderValue : [];
      const frame = readRecord(specification?.window_frame_clause);
      return {
        fn: readFunctionName(expression).toUpperCase(),
        partition: partition.flatMap((entry) => {
          const expr = readRecord(entry)?.expr;
          return (Array.isArray(expr) ? expr : [expr]).map(readColumnReference);
        }),
        order: order.map((entry) => ({
          column: readColumnReference(readRecord(entry)?.expr),
          direction: readString(readRecord(entry)?.type).toUpperCase() || 'ASC',
          nulls: readRecord(entry)?.nulls || null,
        })),
        frame: frame ? [frame.operator, readRecord(frame.left)?.value, readRecord(frame.right)?.value] : null,
      };
    });
  const matchesWindow = (
    before: ReturnType<typeof windowSignature>[number],
    after: ReturnType<typeof windowSignature>[number],
  ) => {
    const compatibleReference = (left: ReturnType<typeof readColumnReference>, right: ReturnType<typeof readColumnReference>) =>
      left && right && left.column === right.column && (!left.table || left.table === right.table);
    return before.fn === after.fn && same(before.frame, after.frame) &&
      before.partition.length === after.partition.length &&
      before.partition.every((column, i) => compatibleReference(column, after.partition[i])) &&
      before.order.length === after.order.length &&
      before.order.every((order, i) => {
        const candidate = after.order[i];
        return order.direction === candidate.direction && same(order.nulls, candidate.nulls) &&
          compatibleReference(order.column, candidate.column);
      });
  };
  const literalSignature = (select: Select) => select.columns.flatMap((column, index) => {
    const record = readRecord(column);
    const expr = unwrapExpression(record?.expr);
    const type = readString(expr?.type);
    return ['number', 'single_quote_string', 'string', 'null', 'bool'].includes(type)
      ? [[index, renderExpression(expr, []), record?.as ?? null]]
      : [];
  });
  const checkSelect = (left: Select, right: Select) => {
    if (!same(sourceSignature(left), sourceSignature(right))) fail('the FROM or JOIN clauses');
    const originalWindows = windowSignature(left);
    const generatedWindows = windowSignature(right);
    if (originalWindows.length !== generatedWindows.length ||
        originalWindows.some((window, index) => !matchesWindow(window, generatedWindows[index]))) {
      fail('the window specifications');
    }
    if (!same(literalSignature(left), literalSignature(right))) fail('the SELECT literals');

    const originalCtes = left.with || [];
    const generatedCtes = right.with || [];
    if (originalCtes.length !== generatedCtes.length) fail('the WITH definitions');
    originalCtes.forEach((cte, index) => {
      const generated = generatedCtes[index];
      const names = (entry: unknown) => {
        const columns = readRecord(entry)?.columns;
        return Array.isArray(columns) ? columns.map((column) => readColumnName(readRecord(column)?.column)) : [];
      };
      if (cte.name.value !== generated.name.value || !same(names(cte), names(generated))) {
        fail(`the definition or output column names of CTE "${cte.name.value}"`);
      }
      const selectBody = (entry: typeof cte) => asSelect(readRecord(entry.stmt)?.ast ?? entry.stmt);
      const originalBody = selectBody(cte);
      const generatedBody = selectBody(generated);
      if (originalBody && generatedBody) checkSelect(originalBody, generatedBody);
      else fail(`the definition of CTE "${cte.name.value}"`);
    });

    const nextSelect = (select: Select) => asSelect(Object.entries(select).find(([key]) => key === '_next')?.[1]);
    const originalSet = nextSelect(left);
    const generatedSet = nextSelect(right);
    if (Boolean(originalSet) !== Boolean(generatedSet) ||
        readRecord(left)?.set_op !== readRecord(right)?.set_op) fail('the set operations');
    if (originalSet && generatedSet) checkSelect(originalSet, generatedSet);
  };

  const original = asSelect(input);
  const generated = asSelect(output);
  if (original && generated) checkSelect(original, generated);
  else fail('the SELECT statement');
};
