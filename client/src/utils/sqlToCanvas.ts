import { AST, Parser, Select } from 'node-sql-parser';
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
const expressionParser = new Parser();
const postgres = { database: 'Postgresql' };
const readNullsPosition = (value: unknown) => readString(value).toUpperCase().replace(/^NULLS\s+/, '');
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

  if (isSelectAst(expression.ast)) return `(${expressionParser.sqlify(expression.ast, postgres)})`;

  switch (expression.type) {
    case 'column_ref':
      if (tables.length && readColumnReference(expression)?.table) return sqlForColumnReference(expression, tables);
      return readColumnName(expression.column);
    case 'canvas_sql':
      return readString(expression.sql);
    case 'cast':
      return expressionParser.exprToSQL(expression, postgres);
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
      if (values.length === 1 && isSelectAst(readRecord(values[0])?.ast)) return renderExpression(values[0], tables);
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
    case 'window_func':
    case 'function': {
      const args = readRecord(expression.args);
      const argumentExpressions =
        args?.type === 'expr_list' && Array.isArray(args.value) ? args.value : args?.expr ? [args.expr] : [];
      const functionName = readFunctionName(expression);
      if (['EXISTS', 'NOT'].includes(functionName.toUpperCase())) {
        return expressionParser.exprToSQL({ ...expression, parentheses: false }, postgres);
      }
      const distinct = args?.distinct ? `${readString(args.distinct)} ` : '';
      const filter = readRecord(expression.filter);
      const filterWhere = filter?.where ? ` FILTER (WHERE ${renderFilterPredicate(filter.where, tables)})` : '';
      const over = expression.over ? renderNestedWindow(expression, tables) : '';
      return `${functionName}(${distinct}${renderFunctionArguments(argumentExpressions, args, tables, false)})${filterWhere}${over}`;
    }
    case 'case': {
      const parts = ['CASE'];
      if (expression.expr) parts.push(renderExpression(expression.expr, tables));
      const clauses = Array.isArray(expression.args) ? expression.args : [];
      clauses.forEach((clauseValue) => {
        const clause = readRecord(clauseValue);
        if (clause?.type === 'when') {
          parts.push(`WHEN ${renderExpression(clause.cond, tables)} THEN ${renderExpression(clause.result, tables)}`);
        } else if (clause?.type === 'else') {
          parts.push(`ELSE ${renderExpression(clause.result, tables)}`);
        } else {
          throw new Error('This CASE expression contains an unsupported clause.');
        }
      });
      return `${parts.join(' ')} END`;
    }
    default:
      throw new Error(`The ${readString(expression.type) || 'unknown'} expression is not supported for canvas import.`);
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
  if (reference.column === '*') return reference.table ? `${quoteIdentifier(reference.table)}.*` : '*';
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

const renderOrderExpression = (entry: unknown, tables: QueryTableType[]): string => {
  const item = readRecord(entry);
  const direction = readString(item?.type).toUpperCase() || 'ASC';
  const nulls = readNullsPosition(item?.nulls);
  if (!['ASC', 'DESC'].includes(direction) || (nulls && !['FIRST', 'LAST'].includes(nulls))) {
    throw new Error('Unsupported sort direction or NULLS position.');
  }
  const order = (tables.length ? sqlForColumnReference(item?.expr, tables) : '') || renderExpression(item?.expr, tables);
  const using = readString(item?.canvasUsing);
  return `${order} ${using ? `USING ${using}` : direction}${nulls ? ` NULLS ${nulls}` : ''}`;
};

const renderFunctionArguments = (
  argumentsList: unknown[], args: AstRecord | null, tables: QueryTableType[], qualify: boolean,
) => {
  const render = (value: unknown) => qualify ? formatSqlOperand(value, tables) : renderExpression(value, tables);
  const values = argumentsList.map(render);
  const separator = readRecord(args?.separator);
  if (separator) {
    if (separator.symbol !== ',' || !separator.delimiter) throw new Error('Unsupported aggregate separator.');
    values.push(render(separator.delimiter));
  }
  const orderBy = Array.isArray(args?.orderby) && args ? args.orderby : [];
  return values.join(', ') + (orderBy.length ? ` ORDER BY ${orderBy.map((key) => renderOrderExpression(key, tables)).join(', ')}` : '');
};

const renderWindowFrame = (specification: AstRecord | null): string => {
  const literal = readString(specification?.canvasFrame);
  if (literal) return literal;
  const frame = readRecord(specification?.window_frame_clause);
  if (!frame) return '';
  if (readString(frame.operator).toUpperCase() === 'BETWEEN') {
    const unit = readString(readRecord(frame.left)?.value).toUpperCase();
    const bounds = readRecord(frame.right)?.value;
    if (['ROWS', 'RANGE', 'GROUPS'].includes(unit) && Array.isArray(bounds) && bounds.length === 2) {
      return `${unit} BETWEEN ${bounds.map((bound) => readString(readRecord(bound)?.value).toUpperCase()).join(' AND ')}`;
    }
  }
  if (readString(frame.type).toLowerCase() === 'rows' && readRecord(frame.expr)?.value) {
    return `ROWS ${readString(readRecord(frame.expr)?.value).toUpperCase()}`;
  }
  throw new Error('This window frame is not supported for canvas import.');
};

const renderWindowFields = (specification: AstRecord | null, tables: QueryTableType[]) => {
  const partition = Array.isArray(specification?.partitionby) && specification ? specification.partitionby : [];
  const order = Array.isArray(specification?.orderby) && specification ? specification.orderby : [];
  const partitions = partition.flatMap((entry) => {
    const value = readRecord(entry)?.expr;
    return (Array.isArray(value) ? value : [value]).map((item) =>
      (tables.length ? sqlForColumnReference(item, tables) : '') || renderExpression(item, tables),
    );
  });
  return {
    partition: partitions.join(', '),
    order: order.map((entry) => renderOrderExpression(entry, tables)).join(', '),
    frame: renderWindowFrame(specification),
  };
};

const renderNestedWindow = (expression: AstRecord, tables: QueryTableType[]): string => {
  const { partition, order, frame } = renderWindowFields(resolveWindowSpecification(expression, new Map()), tables);
  const clauses = [partition && `PARTITION BY ${partition}`, order && `ORDER BY ${order}`, frame];
  return ` OVER (${clauses.filter(Boolean).join(' ')})`;
};

const logicOperator = (node: AstRecord): 'AND' | 'OR' | '' => {
  const operator = readString(node.operator).toUpperCase();
  return node.type === 'binary_expr' && (operator === 'AND' || operator === 'OR') ? operator : '';
};

// The parser groups unparenthesized AND and OR from left to right. Recover
// PostgreSQL precedence before distributing the expression into canvas rows.
const logicalTerms = (node: AstRecord): (AstRecord | 'AND' | 'OR')[] => {
  const operator = logicOperator(node);
  const terms = (value: unknown): (AstRecord | 'AND' | 'OR')[] => {
    const child = readRecord(value);
    if (!child) throw new Error('The WHERE clause contains an unsupported condition.');
    return child.parentheses ? [child] : logicalTerms(child);
  };
  return operator ? [...terms(node.left), operator, ...terms(node.right)] : [node];
};

const toDisjunctiveRows = (node: unknown): AstRecord[][] => {
  const condition = readRecord(node);
  if (!condition || (condition.type !== 'binary_expr' &&
      !['NOT', 'EXISTS'].includes(readFunctionName(condition).toUpperCase()))) {
    throw new Error('This WHERE expression cannot be mapped to an editable filter.');
  }
  if (!logicOperator(condition)) return [[condition]];

  const rows: AstRecord[][] = [];
  let conjunction: AstRecord[][] = [[]];
  logicalTerms(condition).forEach((term) => {
    if (term === 'OR') {
      rows.push(...conjunction);
      conjunction = [[]];
    } else if (term !== 'AND') {
      const alternatives = toDisjunctiveRows(term);
      conjunction = conjunction.flatMap((left) => alternatives.map((right) => [...left, ...right]));
    }
  });
  return [...rows, ...conjunction];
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

const renderFilterPredicate = (value: unknown, tables: QueryTableType[]): string => {
  const expression = unwrapExpression(value);
  if (expression?.type === 'binary_expr') {
    const operator = readString(expression.operator).toUpperCase();
    if (operator === 'AND' || operator === 'OR') {
      return `(${renderFilterPredicate(expression.left, tables)} ${operator} ${renderFilterPredicate(
        expression.right,
        tables,
      )})`;
    }
  }
  return formatSqlOperand(value, tables);
};

const applyWhereConditions = (
  where: unknown,
  columns: QueryColumnType[],
  tables: QueryTableType[],
  metadata: SqlCanvasMetadata,
  isHaving = false,
  mergedColumns: ReadonlySet<string> = new Set(),
): QueryColumnType[] => {
  if (!where) {
    return columns;
  }

  const result = [...columns];
  const applyCondition = (condition: AstRecord, rowIndex: number) => {
    if (condition.type !== 'binary_expr') {
      const label = isHaving ? 'HAVING' : 'WHERE';
      let predicate = result.find((column) => column.fullPredicate && Boolean(column.filter_as_having) === isHaving);
      if (!predicate) {
        predicate = createEmptyColumn({
          id: result.length + 1, column_name: label, column_name_original: label,
          display_in_query: false, fullPredicate: true, filter_as_having: isHaving,
        });
        result.push(predicate);
      }
      const sql = renderExpression(condition, tables);
      const existing = predicate.column_conditions[rowIndex];
      predicate.column_conditions = [...predicate.column_conditions];
      predicate.column_conditions[rowIndex] = existing ? `(${existing}) AND (${sql})` : sql;
      return;
    }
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
      if (leftReference && !leftReference.table && mergedColumns.has(leftReference.column)) {
        target.unqualifiedProjection = true;
      }
      target.display_in_query = false;
      if (isHaving && aggregateName && target.column_aggregate === '') {
        target.column_aggregate = aggregateName;
      }
      result.push(target);
    }

    const operator = readString(condition.operator).toUpperCase();
    const bounds = readRecord(condition.right)?.value;
    const operand = ['BETWEEN', 'NOT BETWEEN'].includes(operator) && Array.isArray(bounds) && bounds.length === 2
      ? bounds.map((bound) => formatSqlOperand(bound, tables)).join(' AND ')
      : formatSqlOperand(condition.right, tables);
    const conditionText = `${operator} ${operand}`;
    target.column_conditions = [...target.column_conditions];
    const existing = target.column_conditions[rowIndex];
    target.column_conditions[rowIndex] = existing ? `${existing} AND ${conditionText}` : conditionText;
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
  const aggregateFilter = readRecord(expression?.filter);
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
    aggregateStar || (!windowFunction && (
      ['function', 'binary_expr', 'unary_expr', 'case', 'cast', 'canvas_sql'].includes(expressionType) || isSelectAst(expression?.ast)
    )) ? renderExpression(expressionInput, tables) : '';
  if (!windowFunction && !aggregateFunction && !directReference && selectLiteral === undefined && !rawExpression) {
    throw new Error(`The ${expressionType || 'unknown'} expression is not supported for canvas import.`);
  }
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
    importedExpression: Boolean(rawExpression),
    column_aggregate: aggregateFunction ? functionName : '',
    is_window_function: windowFunction,
    preserveWindowOutputName: windowFunction && !alias,
    window_function_name: windowFunction ? functionName : '',
  });
  if (selectLiteral !== undefined) mapped.selectLiteral = selectLiteral;

  if (aggregateFunction) {
    if (args?.distinct && readString(args.distinct).toUpperCase() !== 'DISTINCT') {
      throw new Error(`${functionName} uses an unsupported aggregate argument modifier.`);
    }
    mapped.column_aggregate_arguments = renderFunctionArguments(argumentExpressions, args, tables, true);
    mapped.column_aggregate_distinct = readString(args?.distinct).toUpperCase() === 'DISTINCT';
    if (aggregateFilter) {
      if (!aggregateFilter.where) {
        throw new Error(`${functionName} has an unsupported aggregate FILTER clause.`);
      }
      mapped.aggregate_filter = renderFilterPredicate(aggregateFilter.where, tables);
    }
  }

  if (windowFunction) {
    mapped.window_function_arguments = argumentExpressions
      .map((argument) => formatSqlOperand(argument, tables))
      .join(', ');
    const fields = renderWindowFields(resolveWindowSpecification(expression, namedWindows), tables);
    mapped.window_partition_by = fields.partition;
    mapped.window_order_by = fields.order;
    mapped.window_frame = fields.frame;
    if (aggregateFilter?.where) mapped.aggregate_filter = renderFilterPredicate(aggregateFilter.where, tables);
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
  from: unknown,
  metadata: SqlCanvasMetadata,
  knownCtes: CTEType[],
  quotedIdentifiers: ReadonlySet<string>,
  mapDerived: (select: Select, alias: string) => QueryType,
): { tables: QueryTableType[]; joins: JoinType[] } => {
  const fromItems = Array.isArray(from) ? from : from ? [from] : [];
  const sources = fromItems.map(readRecord);
  const tables: QueryTableType[] = [];
  const joins: JoinType[] = [];

  fromItems.forEach((item, index) => {
    const fromRecord = readRecord(item);
    const nestedSelect = readRecord(fromRecord?.expr)?.ast;
    const derivedAlias = readString(fromRecord?.as);
    const derived = isSelectAst(nestedSelect) && derivedAlias && fromItems.length === 1
      ? mapDerived(nestedSelect, derivedAlias)
      : undefined;
    const tableName = readString(fromRecord?.table) || (derived ? derivedAlias : '');
    if (!tableName) {
      throw new Error('This FROM source cannot be shown as a table on the canvas.');
    }
    const tableSchema = readString(fromRecord?.db);
    const sourceAlias = parserSplitCrossJoin(sources, index + 1) ? '' : readString(fromRecord?.as);
    // The parser stores a FROM column-alias list in the flat alias string.
    const aliasList = !quotedIdentifiers.has(sourceAlias)
      ? /^([a-z_][\w$]*)\(\s*([a-z_][\w$]*(?:\s*,\s*[a-z_][\w$]*)*)\s*\)$/i.exec(sourceAlias)
      : null;
    const alias = aliasList ? aliasList[1].toLowerCase() : sourceAlias;
    const aliasColumns = aliasList?.[2].split(',').map((name) => name.trim().toLowerCase());
    const cte = tableSchema ? undefined : knownCtes.find((itemCte) => itemCte.name === tableName);
    const databaseTable = metadata.tables.find(
      (databaseItem) =>
        databaseItem.table_name === tableName && (!tableSchema || databaseItem.table_schema === tableSchema),
    );
    const tableId = index + 1;
    const derivedCte = derived ? { id: derivedAlias, name: derivedAlias, query: derived } : cte;
    const tableColumns = derivedCte
      ? createCteTable(derivedCte).columns.map((column, columnIndex) => ({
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
    if (aliasColumns) {
      if (aliasColumns.length > tableColumns.length) {
        throw new Error(`Cannot resolve the column aliases of table "${alias}".`);
      }
      tableColumns.slice().sort((left, right) => left.ordinal_position - right.ordinal_position)
        .forEach((column, position) => {
          if (aliasColumns[position]) {
            column.column_name = aliasColumns[position];
            column.column_name_original = aliasColumns[position];
          }
        });
    }
    tables.push({
      id: tableId,
      table_name: tableName,
      table_schema: cte ? '' : tableSchema || databaseTable?.table_schema || '',
      table_type: derived ? 'SUBQUERY' : cte ? 'CTE' : databaseTable?.table_type || 'BASE TABLE',
      derivedQuery: derived,
      table_alias: alias,
      table_alias_columns: aliasColumns,
      selectIndex: index,
      columns: tableColumns,
    });

    const joinType = readString(fromRecord?.join);
    const isCrossJoin = joinType.toUpperCase() === 'CROSS JOIN' || parserSplitCrossJoin(sources, index);
    if (joinType && tables.length > 1) {
      const on = readRecord(fromRecord?.on);
      const using = fromRecord?.using;
      const [leftTable, rightTable] = tables;
      const natural = fromRecord?.canvasNatural === true;
      const usingColumns = natural ? leftTable.columns.map((column) => column.column_name)
        .filter((name) => rightTable.columns.some((column) => column.column_name === name))
        : Array.isArray(using) ? using.map((column) => readString(readRecord(column)?.value)) : [];
      const additional: string[] = [];
      const conditions: JoinConditionType[] = [];
      const appendCondition = (condition: AstRecord | null) => {
        if (!condition) return;
        if (condition.type === 'binary_expr' && readString(condition.operator).toUpperCase() === 'AND') {
          appendCondition(readRecord(condition.left));
          appendCondition(readRecord(condition.right));
          return;
        }
        const operator = readString(condition.operator);
        if (condition.type !== 'binary_expr' || !['=', '<>', '!=', '<', '<=', '>', '>='].includes(operator)) {
          throw new Error('JOIN ON supports comparisons joined by AND.');
        }
        const left = readColumnReference(condition.left);
        const right = readColumnReference(condition.right);
        if (!left || !right) {
          if ((!left && !right) || !['number', 'single_quote_string', 'bool', 'null'].includes(
            readString(unwrapExpression(left ? condition.right : condition.left)?.type))) {
            throw new Error('JOIN ON requires column comparisons or comparisons with a literal.');
          }
          additional.push(renderFilterPredicate(condition, tables));
          return;
        }
        const leftTable = tables.find((table) => table.table_alias === left.table || table.table_name === left.table);
        const rightTable = tables.find(
          (table) => table.table_alias === right.table || table.table_name === right.table,
        );
        if (!leftTable || !rightTable) throw new Error('Cannot identify the tables in JOIN ON.');
        conditions.push({
          id: conditions.length,
          operator,
          main_column: left.column,
          main_table: leftTable,
          secondary_column: right.column,
          secondary_table: rightTable,
        });
      };
      if (using || natural) {
        if (fromItems.length !== 2 || (!natural && usingColumns.length === 0) || usingColumns.some((name) => !name) ||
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
      if (additional.length && !conditions.length) {
        throw new Error('JOIN ON requires a column-to-column link on the canvas.');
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
        ...(usingColumns.length || natural ? { usingColumns } : {}),
        ...(natural ? { natural: true } : {}),
        ...(additional.length ? { additionalOn: additional.join(' AND ') } : {}),
      });
    }
  });

  return { tables, joins };
};

const isSelect = (ast: AST): ast is Select => ast.type === 'select';
const isSelectAst = (ast: unknown): ast is Select =>
  isRecord(ast) && ast.type === 'select' && Array.isArray(ast.columns);

export const normalizeSqlForCanvas = (sql: string): string => {
  // The parser drops LIMIT when it follows OFFSET. Normalize FETCH into the
  // equivalent LIMIT-before-OFFSET form without touching quoted text.
  return sql.replace(
    /('(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\/)|(?:\bOFFSET\s+(\d+)\s+)?\bFETCH\s+(?:FIRST|NEXT)\s+(\d+)\s+ROWS?\s+ONLY\b|\bFETCH\b/gi,
    (match, quotedOrComment, offset, limit) => {
      if (quotedOrComment) return match;
      if (limit !== undefined) return `LIMIT ${limit}${offset !== undefined ? ` OFFSET ${offset}` : ''}`;
      throw new Error('FETCH clauses other than FETCH FIRST/NEXT ... ROWS ONLY are not supported for canvas import.');
    },
  );
};

const readPagination = (select: Select) => {
  const limit = readRecord(select.limit);
  const limitValues = limit && Array.isArray(limit.value) ? limit.value : [];
  const hasOffsetSeparator = readString(limit?.seperator).toLowerCase() === 'offset';
  const offsetOnly = hasOffsetSeparator && limitValues.length === 1;
  const limitExpression = readRecord(offsetOnly ? null : limitValues[0]);
  const offsetExpression = readRecord(
    readRecord(readRecord(select)?.offset) || (hasOffsetSeparator ? limitValues[offsetOnly ? 0 : 1] : null),
  );
  const unlimited = readString(limitExpression?.value).toUpperCase() === 'ALL';
  const parsedLimit = limitExpression?.type === 'number' ? Number(limitExpression.value) : null;
  const parsedOffset = offsetExpression?.type === 'number' ? Number(offsetExpression.value) : 0;
  if (
    (limitValues.length > 0 &&
      !offsetOnly &&
      !unlimited &&
      (parsedLimit === null || !Number.isSafeInteger(parsedLimit) || parsedLimit < 0)) ||
    (offsetExpression && (!Number.isSafeInteger(parsedOffset) || parsedOffset < 0))
  ) {
    throw new Error('Only numeric LIMIT and OFFSET values are supported for canvas import.');
  }
  return { limit: parsedLimit, offset: parsedOffset, withTies: Boolean(limit?.canvasWithTies) };
};

const setOperandKey = '_next';

const findUnparenthesizedSetTail = (select: Select): Select | null => {
  let tail = select;
  let next = readRecord(tail)?.[setOperandKey];
  while (isSelectAst(next)) {
    tail = next;
    next = readRecord(tail)?.[setOperandKey];
  }
  return readRecord(tail)?.parentheses_symbol ? null : tail;
};

const renderSetOrder = (item: unknown): string => {
  const order = readRecord(item);
  const reference = readColumnReference(order?.expr);
  const expression = unwrapExpression(order?.expr);
  if ((!reference || reference.table) && expression?.type !== 'number') {
    throw new Error('Set operations can only be ordered by an output column name or number.');
  }
  const name = reference ? quoteIdentifier(reference.column) : String(expression?.value);
  const direction = readString(order?.type).toUpperCase() || 'ASC';
  const nulls = readString(order?.nulls).toUpperCase();
  if (!['ASC', 'DESC'].includes(direction) || (nulls && !['FIRST', 'LAST'].includes(nulls))) {
    throw new Error('Unsupported ORDER BY for a set operation.');
  }
  return `${name} ${direction}${nulls ? ` NULLS ${nulls}` : ''}`;
};

const mapSelect = (
  select: Select,
  template: QueryType,
  metadata: SqlCanvasMetadata,
  id: number,
  queryName: string,
  inheritedCtes: CTEType[],
  quotedIdentifiers: ReadonlySet<string>,
  setTail: Select | null = null,
  isSetOperand = false,
): QueryType => {
  const nextSelect = readRecord(select)?.[setOperandKey];
  const hasSet = isSelectAst(nextSelect);
  const compoundTail = hasSet && !isSetOperand ? findUnparenthesizedSetTail(select) : setTail;
  const parenthesizedSetOperand = (hasSet || isSetOperand) && Boolean(readRecord(select)?.parentheses_symbol);
  const editableSetResult = hasSet && !isSetOperand && !parenthesizedSetOperand ? compoundTail : null;

  const { ctes, withRecursive } = mapCteDefinitions(select.with, template, metadata, inheritedCtes, quotedIdentifiers);
  const availableCtes = [...ctes, ...inheritedCtes];
  const { tables, joins } = mapFromTables(
    select.from, metadata, availableCtes, quotedIdentifiers,
    (source, alias) => mapSelect(source, template, metadata, -1, alias, availableCtes, quotedIdentifiers),
  );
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
    select.having, select.groupby, select.orderby, select.distinct, select.window,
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
    const reference = readColumnReference(expressionInput);
    if (reference) {
      const alias = !reference.table && columnsBeforeConditions.find((column) => column.column_alias === reference.column);
      return alias || columnsBeforeConditions.find((column) =>
        column.column_name === reference.column &&
        (!reference.table || column.table_alias === reference.table || column.table_name === reference.table),
      );
    }
    const renderedExpression = renderExpression(expressionInput, tables);
    return columnsBeforeConditions.find((column) => column.column_name === renderedExpression);
  };
  const ensureExpressionColumn = (expression: unknown): QueryColumnType => {
    const existing = findExpressionColumn(expression);
    if (existing) return existing;
    const mapped = mapSelectExpression(expression, null, tables, columnsBeforeConditions.length + 1, metadata);
    mapped.display_in_query = false;
    columnsBeforeConditions.push(mapped);
    return mapped;
  };

  const groupBy = readRecord(select.groupby);
  if (select.groupby) {
    const groupExpressions = groupBy && Array.isArray(groupBy.columns) ? groupBy.columns : null;
    if (!groupExpressions?.length) {
      throw new Error('Only a simple GROUP BY column or expression list is supported for canvas import.');
    }
    groupExpressions.forEach((groupExpression) => {
      const record = readRecord(groupExpression);
      const expression = record?.expr || groupExpression;
      const column = ensureExpressionColumn(expression);
      column.column_group_by = true;
    });
  }

  const distinct = readRecord(select.distinct);
  const distinctOn = distinct?.type === 'DISTINCT ON' || Array.isArray(distinct?.columns);
  if (distinctOn) {
    const distinctColumns = distinct && Array.isArray(distinct.columns) ? distinct.columns : [];
    distinctColumns.forEach((distinctColumn) => {
      const record = readRecord(distinctColumn);
      ensureExpressionColumn(record?.expr || distinctColumn).column_distinct_on = true;
    });
  }

  const orderScope = editableSetResult || (select !== compoundTail ? select : null);
  const rawOrderBy = orderScope?.orderby;
  const orderBy = Array.isArray(rawOrderBy) ? rawOrderBy : [];
  if (editableSetResult) orderBy.forEach(renderSetOrder);
  orderBy.forEach((orderItem, orderIndex) => {
    const item = readRecord(orderItem);
    const column = ensureExpressionColumn(item?.expr);
    column.column_order = true;
    column.column_order_dir = readString(item?.type).toUpperCase() !== 'DESC';
    column.column_order_nr = orderIndex + 1;
    column.column_nulls_position = readNullsPosition(item?.nulls);
  });

  const columns = applyWhereConditions(
    select.having,
    applyWhereConditions(select.where, columnsBeforeConditions, tables, metadata, false, usingKeys),
    tables,
    metadata,
    true,
  );
  const { limit: parsedLimit, offset: parsedOffset, withTies } = select === compoundTail
    ? { limit: null, offset: 0, withTies: false }
    : readPagination(editableSetResult || select);
  const query: QueryType = {
    ...template,
    id,
    queryName,
    queryType: 'SELECT',
    explicitGrouping: Boolean(select.groupby),
    withRecursive,
    distinct: typeof select.distinct === 'boolean' ? select.distinct : distinctOn || distinct?.type === 'DISTINCT',
    offset: parsedOffset,
    withTies,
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
    setResult: hasSet ? {
      ...(parenthesizedSetOperand && compoundTail && !isSetOperand
        ? readPagination(compoundTail)
        : { limit: null, offset: 0, withTies: false }),
      orderBy: parenthesizedSetOperand && compoundTail && !isSetOperand && Array.isArray(compoundTail.orderby)
        ? compoundTail.orderby.map(renderSetOrder)
        : [],
    } : undefined,
    parenthesizedSetOperand,
    using: [],
    lastTableId: tables.length,
    lastColumnId: columns.length,
    sql: '',
    result: null,
    error: null,
    querying: false,
  };
  const selectRecord = readRecord(select);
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
        query: mapSelect(nextSelect, template, metadata, -1, `${queryName} set`, availableCtes, quotedIdentifiers, compoundTail, true),
      },
    ];
  }
  return query;
};

const containsCteSource = (value: unknown, name: string): boolean => {
  if (Array.isArray(value)) return value.some((item) => containsCteSource(item, name));
  const record = readRecord(value);
  if (!record) return false;
  const sources = Array.isArray(record.from) ? record.from : [];
  return sources.some((entry) => {
    const source = readRecord(entry);
    return source?.table === name && !source.db;
  }) || Object.values(record).some((item) => containsCteSource(item, name));
};

function mapCteDefinitions(
  value: unknown, template: QueryType, metadata: SqlCanvasMetadata, inheritedCtes: CTEType[],
  quotedIdentifiers: ReadonlySet<string>,
) {
  const definitions = Array.isArray(value) ? value.map(readRecord) : [];
  const withRecursive = definitions.some((cte) => cte?.recursive === true);
  const ctes: CTEType[] = [];
  definitions.forEach((cte, index) => {
    const name = readString(readRecord(cte?.name)?.value);
    const statement = readRecord(cte?.stmt);
    const body = statement?.ast ?? statement;
    if (!name || !isSelectAst(body)) throw new Error('The CTE "' + name + '" must contain a supported SELECT.');
    const columnAliases = Array.isArray(cte?.columns)
      ? cte?.columns.map((column: unknown) => readColumnName(readRecord(column)?.column))
      : undefined;
    const materialization = readString(cte?.canvasMaterialization);
    const search = cte?.canvasSearch as CTEType['search'];
    const cycle = cte?.canvasCycle as CTEType['cycle'];
    const recursive = withRecursive && containsCteSource(body, name);
    const scope = [...ctes, ...inheritedCtes];
    let recursiveScope = scope;
    const mapped = {
      id: 'cte-' + (index + 1) + '-' + name, name, recursive, columnAliases,
      search, cycle,
      materialization: materialization === 'MATERIALIZED' || materialization === 'NOT MATERIALIZED'
        ? materialization : undefined,
    } as Omit<CTEType, 'query'>;
    if (recursive) {
      const operand = readRecord(body)?.[setOperandKey];
      const operator = readString(readRecord(body)?.set_op).toLowerCase();
      const anchor = { ...body, [setOperandKey]: undefined, set_op: undefined };
      if (!['union', 'union all'].includes(operator) || !isSelectAst(operand) ||
          containsCteSource(anchor, name) || !containsCteSource(operand, name)) {
        throw new Error('A recursive CTE needs a non-recursive anchor followed by UNION or UNION ALL and a recursive term.');
      }
      const anchorQuery = mapSelect(anchor, template, metadata, -1, name, scope, quotedIdentifiers);
      const provisional = { ...mapped, query: anchorQuery, search: undefined, cycle: undefined };
      const output = createCteTable(provisional, true);
      const hasColumn = (column: string) => output.columns.some((candidate) => candidate.column_name === column);
      if ([...(search?.columns || []), ...(cycle?.columns || [])].some((column) => !hasColumn(column))) {
        throw new Error('SEARCH and CYCLE must reference an output column from the recursive CTE.');
      }
      recursiveScope = [provisional, ...scope];
    } else if (search || cycle) {
      throw new Error('SEARCH and CYCLE require a recursive CTE.');
    }
    const query = mapSelect(body, template, metadata, -1, name, recursiveScope, quotedIdentifiers);
    if (recursive || columnAliases ||
        body.columns.some((column) => readColumnReference(readRecord(column)?.expr)?.column === '*')) {
      createCteTable({ ...mapped, query }, true);
    }
    ctes.push({ ...mapped, query });
  });
  return { ctes, withRecursive };
}

const mutationTypes = ['insert', 'update', 'delete'];
const mutationLiteral = (value: unknown): string => {
  const expr = readRecord(value);
  if (expr?.type === 'default' && readString(expr.value).toUpperCase() === 'DEFAULT') return 'DEFAULT';
  if (expr && ['number', 'string', 'single_quote_string', 'bool', 'null'].includes(readString(expr.type))) {
    return renderExpression(expr, []);
  }
  throw new Error('Mutation values must be literals, NULL or DEFAULT for canvas import.');
};

const mapMutation = (
  ast: AstRecord, template: QueryType, metadata: SqlCanvasMetadata, quotedIdentifiers: ReadonlySet<string>,
): QueryType => {
  const type = readString(ast.type);
  const source = Array.isArray(ast.table) && ast.table.length === 1 ? readRecord(ast.table[0]) : null;
  const update = type === 'update';
  if (!source || (!update && (source.as || ast.with)) || ast.using || ast.partition || ast.conflict ||
      ast.orderby || ast.limit || (type === 'delete' && (!Array.isArray(ast.from) || ast.from.length !== 1))) {
    throw new Error('This mutation shape cannot be represented on the canvas.');
  }
  const from = update && Array.isArray(ast.from) ? ast.from.map(readRecord) : [];
  if (from.some((item) => !item?.table || item.join || item.expr)) {
    throw new Error('UPDATE FROM sources must be named tables or CTEs.');
  }
  const { ctes, withRecursive } = mapCteDefinitions(ast.with, template, metadata, [], quotedIdentifiers);
  const { tables } = mapFromTables([source, ...from], metadata, ctes, quotedIdentifiers, () => {
    throw new Error('A mutation source must be a table or CTE.');
  });
  const [table, ...fromTables] = tables;
  if (!table?.columns.length || table.table_type === 'CTE') throw new Error('Cannot resolve mutation target table.');
  if (fromTables.some((item) => !item.columns.length)) throw new Error('Cannot resolve an UPDATE FROM source.');
  const tableRef = (item: QueryTableType) => item.table_alias || item.table_name;
  if (new Set(tables.map(tableRef)).size !== tables.length) throw new Error('UPDATE table names or aliases must be unique.');
  const query: QueryType = {
    ...template, queryType: type.toUpperCase(), activeTab: 'main', tables, columns: [],
    joins: [], ctes, withRecursive, sets: [], using: fromTables.map((item) => ({
      id: item.id, main_table: item, conditions: [],
    })), where: [], mainQueryBackup: null, selectStateBackup: null,
    returning: false, fromQuery: false, rows: 1, filterRows: 1, distinct: false, explicitGrouping: false,
    limit: false, offset: 0, withTies: false, setResult: undefined, parenthesizedSetOperand: false,
    lastTableId: Math.max(...tables.map((item) => item.id)), lastColumnId: 0, sql: '', result: null, error: null, querying: false,
  };
  const resolveRef = (ref: { column: string; table: string }) => {
    const matches = tables.filter((item) => (!ref.table || ref.table === tableRef(item)) &&
      item.columns.some((column) => column.column_name === ref.column));
    if (matches.length !== 1) throw new Error('Cannot resolve mutation column "' + ref.column + '" uniquely.');
    return matches[0];
  };
  const columnFor = (name: string, owner = table) => {
    const existing = query.columns.find((column) => column.column_name === name && column.table_id === owner.id);
    if (existing) return existing;
    const sourceColumn = owner.columns.find((column) => column.column_name === name);
    if (!sourceColumn) throw new Error('Cannot resolve mutation column "' + name + '".');
    const column = { ...sourceColumn, id: query.columns.length + 1, display_in_query: true, value_enabled: false };
    query.columns.push(column);
    return column;
  };
  const renderValue = (value: unknown): string => {
    const ref = readColumnReference(value);
    if (ref) {
      const owner = resolveRef(ref);
      return quoteIdentifier(tableRef(owner)) + '.' + quoteIdentifier(ref.column);
    }
    const expression = readRecord(value);
    const operator = readString(expression?.operator);
    if (expression?.type === 'binary_expr' && ['+', '-', '*', '/', '%', '||'].includes(operator)) {
      return '(' + renderValue(expression.left) + ' ' + operator + ' ' + renderValue(expression.right) + ')';
    }
    return mutationLiteral(value);
  };

  if (type === 'insert') {
    const rows = readRecord(ast.values)?.values;
    if (!Array.isArray(ast.columns) || !ast.columns.length || !Array.isArray(rows) || !rows.length) {
      throw new Error('INSERT requires an explicit column list and VALUES for canvas import.');
    }
    const names = ast.columns.map((column) => readString(readRecord(column)?.value));
    if (new Set(names).size !== names.length) throw new Error('Duplicate INSERT columns cannot be imported.');
    const values = rows.map((row) => readRecord(row)?.value);
    if (!values.every((row) => Array.isArray(row) && row.length === names.length)) {
      throw new Error('Each VALUES row must match the INSERT column list.');
    }
    query.rows = values.length;
    names.forEach((name, index) => {
      columnFor(name).column_values = values.map((row, id) => {
        const expr = readRecord((row as unknown[])[index]);
        const importedSql = mutationLiteral(expr);
        const value = ['string', 'single_quote_string'].includes(readString(expr?.type))
          ? readString(expr?.value) : importedSql;
        return { id, value, importedSql };
      });
    });
  }
  if (type === 'update') {
    if (!Array.isArray(ast.set) || !ast.set.length) throw new Error('UPDATE requires SET values for canvas import.');
    ast.set.forEach((item) => {
      const ref = readColumnReference(item);
      if (!ref) throw new Error('UPDATE requires simple column assignments for canvas import.');
      if (ref.table && ref.table !== tableRef(table)) throw new Error('SET requires a target table column.');
      const column = columnFor(ref.column);
      if (column.value_enabled) throw new Error('Duplicate UPDATE columns cannot be imported.');
      column.column_value = renderValue(readRecord(item)?.value);
      column.value_enabled = true;
    });
  }
  if (ast.where) {
    const rows = toDisjunctiveRows(ast.where);
    query.filterRows = rows.length;
    rows.forEach((conditions, id) => conditions.forEach((condition) => {
      const ref = readColumnReference(condition.left);
      const operator = readString(condition.operator);
      if (!ref || !['=', '<>', '!=', '<', '>', '<=', '>=', 'IS', 'IS NOT'].includes(operator)) {
        throw new Error('Canvas mutation filters require a comparison with a column.');
      }
      const owner = resolveRef(ref);
      const right = readColumnReference(condition.right);
      if (update && rows.length === 1 && operator === '=' && right) {
        const rightTable = resolveRef(right);
        const sourceTable = owner.id === table.id ? rightTable : owner;
        const join = query.using.find((item) => item.main_table.id === sourceTable.id);
        if (join && (owner.id === table.id || rightTable.id === table.id)) {
          join.conditions.push({
            id: join.conditions.length, secondary_table: table,
            secondary_column: owner.id === table.id ? ref.column : right.column,
            main_column: owner.id === table.id ? right.column : ref.column,
          });
          return;
        }
      }
      const column = columnFor(ref.column, owner);
      if (column.column_filters.some((item) => item.id === id && item.filter)) {
        throw new Error('Canvas mutation filters support one comparison per column in each criteria row.');
      }
      column.column_filters = column.column_filters.filter((item) => item.id !== id);
      column.column_filters.push({ id, filter: operator + ' ' + (update ? renderValue(condition.right) : mutationLiteral(condition.right)) });
    }));
  }

  const returning = readRecord(ast.returning)?.columns;
  if (Array.isArray(returning)) {
    const wildcard = returning.length === 1 ? readColumnReference(returning[0]) : null;
    if (returning.length === 1 && (returning[0] === '*' || wildcard?.column === '*')) {
      if (wildcard?.table && wildcard.table !== tableRef(table)) throw new Error('RETURNING * must refer to the target table.');
      query.returning = true;
    } else {
      returning.forEach((item) => {
        const ref = readColumnReference(item);
        if (!ref || ref.column === '*' || readRecord(item)?.as) throw new Error('RETURNING requires unaliased columns.');
        const before = query.columns.length;
        const owner = resolveRef(ref);
        if (owner.id !== table.id) throw new Error('RETURNING columns must belong to the mutation target.');
        const column = columnFor(ref.column, owner);
        if (column.returning) throw new Error('Duplicate RETURNING columns cannot be imported.');
        column.returning = true;
        column.returningOnly = query.columns.length > before;
      });
    }
  }
  query.columns.forEach((column) => {
    if (type === 'insert' && column.returningOnly) {
      column.column_values = Array.from({ length: query.rows }, (_, id) => ({ id, value: '' }));
    }
    column.column_filters = Array.from({ length: query.filterRows }, (_, id) =>
      column.column_filters.find((filter) => filter.id === id) || { id, filter: '' });
  });
  query.lastColumnId = query.columns.length;
  return query;
};

export const mapSqlAstToQueryState = (
  ast: AST | AST[],
  template: QueryType,
  metadata: SqlCanvasMetadata,
  quotedIdentifiers: ReadonlySet<string> = new Set(),
  inheritedCtes: CTEType[] = [],
): QueryType => {
  const statements = Array.isArray(ast) ? ast : [ast];
  if (statements.length !== 1) throw new Error('Only one SQL statement can be applied to a workspace.');
  const [statement] = statements;
  if (!isSelect(statement)) {
    if (mutationTypes.includes(statement.type)) return mapMutation(statement as unknown as AstRecord, template, metadata, quotedIdentifiers);
    throw new Error('This SQL statement has no visual workspace.');
  }
  return mapSelect(statement, template, metadata, template.id, template.queryName, inheritedCtes, quotedIdentifiers);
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
  const predicateSignature = (value: unknown): unknown => {
    const expression = unwrapExpression(value);
    if (!expression) return fail('the aggregate FILTER clauses');
    if (expression.type === 'binary_expr') {
      return [
        readString(expression.operator).toUpperCase(),
        predicateSignature(expression.left),
        predicateSignature(expression.right),
      ];
    }
    if (expression.type === 'column_ref') {
      return ['column', readColumnName(expression.column)];
    }
    if (expression.type === 'unary_expr') {
      return [readString(expression.operator).toUpperCase(), predicateSignature(expression.expr)];
    }
    return [readString(expression.type), renderExpression(expression, [])];
  };
  const sourceSignature = (select: Select) => {
    const sources = Array.isArray(select.from) ? select.from : select.from ? [select.from] : [];
    const records = sources.map(readRecord);
    const comparisons = (node: unknown): string[] => {
      const expression = readRecord(node);
      if (!expression) return [];
      if (readString(expression.operator).toUpperCase() === 'AND') {
        return [...comparisons(expression.left), ...comparisons(expression.right)];
      }
      const operator = readString(expression.operator);
      const sides = [expression.left, expression.right].map((side) =>
        JSON.stringify(readColumnReference(side) || predicateSignature(side)));
      if (['=', '<>', '!='].includes(operator)) sides.sort();
      return [JSON.stringify([operator, sides])];
    };
    return records.map((record, index) => {
      const using = record?.using;
      return [
        record?.table,
        Boolean(readRecord(record?.expr)?.ast),
        parserSplitCrossJoin(records, index + 1) ? null : record?.as ?? null,
        parserSplitCrossJoin(records, index) ? 'CROSS JOIN' :
          readString(record?.join).toUpperCase().replace(/^(LEFT|RIGHT) OUTER JOIN$/, '$1 JOIN'),
        record?.canvasNatural ? 'NATURAL' : Array.isArray(using) ? using.map((key) => readRecord(key)?.value) : null,
        comparisons(record?.on).sort(),
      ];
    });
  };
  const windowSignature = (select: Select) => expressionList(select)
    .filter((expression) => expression?.over || expression?.type === 'window_func')
    .map((expression) => {
      const specification = resolveWindowSpecification(expression, readNamedWindows(select));
      const partition = Array.isArray(specification?.partitionby) && specification ? specification.partitionby : [];
      const order = Array.isArray(specification?.orderby) && specification ? specification.orderby : [];
      const args = readRecord(expression?.args);
      const items = Array.isArray(args?.value) && args ? args.value : args?.expr ? [args.expr] : [];
      return {
        fn: readFunctionName(expression).toUpperCase(),
        args: items.map((item) => renderExpression(item, [])),
        partition: partition.flatMap((entry) => {
          const expr = readRecord(entry)?.expr;
          return (Array.isArray(expr) ? expr : [expr]).map((item) => renderExpression(item, []));
        }),
        order: order.map((entry) => {
          const item = readRecord(entry);
          return [renderExpression(item?.expr, []), readString(item?.type).toUpperCase() || 'ASC',
            readNullsPosition(item?.nulls), readString(item?.canvasUsing)];
        }),
        frame: renderWindowFrame(specification),
        filter: readRecord(expression?.filter)?.where ? predicateSignature(readRecord(expression?.filter)?.where) : null,
      };
    });
  const literalSignature = (select: Select) => select.columns.flatMap((column, index) => {
    const record = readRecord(column);
    const expr = unwrapExpression(record?.expr);
    const type = readString(expr?.type);
    return ['number', 'single_quote_string', 'string', 'null', 'bool'].includes(type)
      ? [[index, renderExpression(expr, []), record?.as ?? null]]
      : [];
  });
  const groupBySignature = (select: Select) => {
    if (!select.groupby) return [];
    const groupBy = readRecord(select.groupby);
    if (!groupBy || !Array.isArray(groupBy.columns)) return fail('the GROUP BY clauses');
    return groupBy.columns.map((entry) => {
      const expression = readRecord(entry)?.expr || entry;
      const reference = readColumnReference(expression);
      const selectedAlias = reference && select.columns.find(
        (column) => readString(readRecord(column)?.as) === reference.column,
      );
      return renderExpression(readRecord(selectedAlias)?.expr || expression, []);
    });
  };
  const aggregateSignature = (select: Select) => select.columns.flatMap((column, index) => {
    const record = readRecord(column);
    const expression = unwrapExpression(record?.expr);
    if (expression?.type !== 'aggr_func' || expression.over) return [];
    const args = readRecord(expression.args);
    const filter = readRecord(expression.filter);
    return [[
      index,
      readFunctionName(expression).toUpperCase(),
      readString(args?.distinct).toUpperCase(),
      renderFunctionArguments(args?.expr ? [args.expr] : [], args, [], false),
      filter?.where ? predicateSignature(filter.where) : null,
    ]];
  });
  const caseSignature = (select: Select) => select.columns.flatMap((column, index) => {
    const record = readRecord(column);
    const expression = unwrapExpression(record?.expr);
    return expression?.type === 'case' ? [[index, renderExpression(expression, []), record?.as ?? null]] : [];
  });
  const filterRowsSignature = (condition: unknown) => condition
    ? toDisjunctiveRows(condition).map((row) =>
        row.map((item) => JSON.stringify(predicateSignature(item))).sort().join('|'),
      ).sort()
    : [];
  const orderSignature = (select: Select) => (select.orderby || []).map((entry) => {
    const item = readRecord(entry);
    const reference = readColumnReference(item?.expr);
    const alias = reference && !reference.table
      ? select.columns.find((column) => readRecord(column)?.as === reference.column)
      : undefined;
    const expression = unwrapExpression(readRecord(alias)?.expr || item?.expr);
    const value = expression?.over
      ? [readFunctionName(expression).toUpperCase(), renderExpression(readRecord(expression.args)?.expr, [])]
      : renderExpression(expression, []);
    return [value, readString(item?.type).toUpperCase() || 'ASC', readNullsPosition(item?.nulls)];
  });
  const checkSelect = (left: Select, right: Select) => {
    if (!same(sourceSignature(left), sourceSignature(right))) fail('the FROM or JOIN clauses');
    const derivedSources = (select: Select) => (Array.isArray(select.from) ? select.from : [])
      .map((source) => readRecord(readRecord(source)?.expr)?.ast)
      .filter(isSelectAst);
    const leftDerived = derivedSources(left);
    const rightDerived = derivedSources(right);
    if (leftDerived.length !== rightDerived.length) fail('the FROM subqueries');
    leftDerived.forEach((subquery, index) => checkSelect(subquery, rightDerived[index]));
    const expandsWildcard = left.columns.some((column) => {
      const ref = readColumnReference(readRecord(column)?.expr);
      return ref?.column === '*' && !ref.table;
    });
    if (!expandsWildcard && left.columns.length !== right.columns.length) fail('the SELECT projections');
    if (!same(readPagination(left), readPagination(right))) fail('the LIMIT or OFFSET clauses');
    if (!same(orderSignature(left), orderSignature(right))) fail('the ORDER BY clauses');
    if (!same(filterRowsSignature(left.where), filterRowsSignature(right.where)) ||
        !same(filterRowsSignature(left.having), filterRowsSignature(right.having))) {
      fail('the WHERE or HAVING conditions');
    }
    if (!same(windowSignature(left), windowSignature(right))) fail('the window specifications');
    if (!same(literalSignature(left), literalSignature(right))) fail('the SELECT literals');
    if (!same(groupBySignature(left), groupBySignature(right))) fail('the GROUP BY clauses');
    if (!same(aggregateSignature(left), aggregateSignature(right))) {
      fail('aggregate DISTINCT or FILTER clauses');
    }
    if (!same(caseSignature(left), caseSignature(right))) fail('the CASE expressions');

    checkCteDefinitions(left.with, right.with);

    const nextSelect = (select: Select) => asSelect(Object.entries(select).find(([key]) => key === '_next')?.[1]);
    const originalSet = nextSelect(left);
    const generatedSet = nextSelect(right);
    if (Boolean(originalSet) !== Boolean(generatedSet) ||
        readRecord(left)?.set_op !== readRecord(right)?.set_op) fail('the set operations');
    if (originalSet && Boolean(readRecord(left)?.parentheses_symbol) !== Boolean(readRecord(right)?.parentheses_symbol)) {
      fail('the scope of the set operands');
    }
    if (originalSet && generatedSet) checkSelect(originalSet, generatedSet);
  };

  const checkCteDefinitions = (left: unknown, right: unknown) => {
    const originalCtes = Array.isArray(left) ? left.map(readRecord) : [];
    const generatedCtes = Array.isArray(right) ? right.map(readRecord) : [];
    if (originalCtes.length !== generatedCtes.length) fail('the WITH definitions');
    originalCtes.forEach((cte, index) => {
      const generated = generatedCtes[index];
      const signature = (entry: AstRecord | null) => [
        readRecord(entry?.name)?.value,
        Array.isArray(entry?.columns) ? entry?.columns.map((column: unknown) => readColumnName(readRecord(column)?.column)) : [],
        Boolean(entry?.recursive), entry?.canvasMaterialization, entry?.canvasSearch, entry?.canvasCycle,
      ];
      const name = readRecord(cte?.name)?.value;
      if (!same(signature(cte), signature(generated))) fail('the definition or output names of CTE "' + name + '"');
      const originalBody = asSelect(readRecord(cte?.stmt)?.ast ?? cte?.stmt);
      const generatedBody = asSelect(readRecord(generated?.stmt)?.ast ?? generated?.stmt);
      if (originalBody && generatedBody) checkSelect(originalBody, generatedBody);
      else fail('the definition of CTE "' + name + '"');
    });
  };

  const single = (value: AST | AST[]) => Array.isArray(value) && value.length === 1 ? value[0] : value;
  const originalStatement = readRecord(single(input));
  const generatedStatement = readRecord(single(output));
  if (originalStatement && generatedStatement && mutationTypes.includes(readString(originalStatement.type))) {
    const signature = (statement: AstRecord) => {
      const targets = Array.isArray(statement.table) ? statement.table : [];
      const returning = readRecord(statement.returning)?.columns;
      const conditions = statement.where ? toDisjunctiveRows(statement.where).map((row) => row.map((condition) => {
        const left = predicateSignature(condition.left);
        const right = predicateSignature(condition.right);
        const sides = [JSON.stringify(left), JSON.stringify(right)];
        if (condition.operator === '=') sides.sort();
        return JSON.stringify([condition.operator, sides]);
      }).sort()).sort() : [];
      const tables = (items: unknown[]) => items.map((item) => {
        const ref = readRecord(item);
        return [ref?.table, ref?.as ?? null];
      });
      const assignments = Array.isArray(statement.set) ? statement.set.map((item) => [
        readColumnReference(item)?.column, predicateSignature(readRecord(item)?.value),
      ]) : null;
      return [statement.type, tables(targets), statement.type === 'update' && Array.isArray(statement.from) ? tables(statement.from) : [],
        Array.isArray(statement.columns) ? statement.columns.map((column) => readRecord(column)?.value) : null,
        statement.values ?? null, assignments, conditions,
        Array.isArray(returning) ? returning.map((item) => readColumnReference(item)?.column || item) : null];
    };
    if (!same(signature(originalStatement), signature(generatedStatement))) fail('the mutation statement');
    checkCteDefinitions(originalStatement.with, generatedStatement.with);
    return;
  }
  const original = asSelect(input);
  const generated = asSelect(output);
  if (original && generated) checkSelect(original, generated);
  else fail('the SELECT statement');
};
