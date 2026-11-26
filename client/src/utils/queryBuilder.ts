/**
 * PostgreSQL Query Builder Utility
 *
 * This module provides a comprehensive set of utilities for building PostgreSQL queries
 * using the squel query builder. It handles various SQL operations, including:
 * - SELECT queries with complex joins
 * - INSERT operations
 * - UPDATE operations
 * - DELETE operations
 * - Set operations (UNION, INTERSECT, EXCEPT)
 * - Column and table aliasing
 * - Filtering and conditions
 * - Ordering and grouping
 *
 * The module is designed to work with a visual query builder interface, allowing
 * users to construct complex SQL queries through a graphical interface.
 */

import * as _ from 'lodash';
import squel, { JoinMixin } from 'squel';
import { CTEType, QueryColumnType, JoinType, QueryTableType, QueryType, SetType } from '../types/queryTypes';
import { ReservedKeywordType } from '../types/hostTypes';
import { sqlTokens, topLevelSqlTokens } from './sqlTokens';

/**
 * Determines if a SQL identifier needs quoting and returns the properly quoted version if necessary.
 * Quotes are added only when:
 * 1. The identifier contains spaces
 * 2. The identifier contains special characters
 * 3. The identifier is a PostgreSQL reserved keyword
 * @param identifier The SQL identifier to potentially quote
 * @returns The identifier, quoted if necessary
 */
const quoteIdentifier = (identifier: string): string => {
  if (!identifier) return identifier;

  // If already quoted, return as is
  if (identifier.startsWith('"') && identifier.endsWith('"')) {
    return identifier;
  }

  const reservedKeywordsArray = JSON.parse(sessionStorage.getItem('psql_reserved_keywords') || '[]');
  const reservedKeywords = new Set(
    reservedKeywordsArray.map((keyword: ReservedKeywordType) => keyword.word.toLowerCase()),
  );

  // Check if it's a reserved word (case-insensitive)
  if (reservedKeywords.has(identifier.toLowerCase())) {
    return `"${identifier}"`;
  }

  // Check if it contains spaces or special characters
  const needsQuoting = /[A-Z\s!"#$%&'()*+,\-./:;<=>?@[\\\]^`{|}~]/.test(identifier);

  return needsQuoting ? `"${identifier.replace(/"/g, '""')}"` : identifier;
};

const formatTableReference = (table: { table_name: string; table_schema?: string }): string => {
  const tableName = quoteIdentifier(table.table_name);
  const tableSchema = table.table_schema?.trim();
  return tableSchema ? `${quoteIdentifier(tableSchema)}.${tableName}` : tableName;
};

/**
 * Initialize PostgreSQL flavor of squel query builder
 */
const squelPostgres = squel.useFlavour('postgres');

/**
 * Adds ORDER BY clauses to a query based on column configuration
 * Handles complex cases including:
 * - Ordering by aliases
 * - Ordering by aggregate functions
 * - Ordering by expressions
 * - NULLS FIRST/NULLS LAST positioning
 * @param column The column configuration containing ordering information
 * @param query The squel query object to modify
 */
const addOrder = (column: QueryColumnType, query: squel.PostgresSelect, tables: QueryTableType[]) => {
  // Helper function to check if a string is an expression (contains operators)
  const isExpression = (str: string) => {
    // Check for common SQL operators
    const operators = ['||', '+', '-', '*', '/', 'AND', 'OR', 'IN', 'LIKE', 'IS', 'NOT', 'NULL'];
    return operators.some((op) => str.includes(op));
  };

  // Helper function to add null position to order by clause
  const addOrderWithNullsPosition = (field: string, direction: boolean) => {
    const orderClause = `${field} ${direction ? 'ASC' : 'DESC'}${column.column_nulls_position ? ` NULLS ${column.column_nulls_position}` : ''}`;
    query.order(orderClause, null, { dontQuote: true });
  };

  if (column.is_window_function) {
    const field = column.column_alias
      ? quoteIdentifier(column.column_alias)
      : renderWindowProjection(column, tables).expression;
    addOrderWithNullsPosition(field, column.column_order_dir);
    return;
  }

  // If we have an alias, use it directly for aggregate and single-line functions
  if (
    column.column_alias.length > 0 &&
    (column.column_aggregate.length > 0 || column.column_single_line_function.length > 0)
  ) {
    addOrderWithNullsPosition(quoteIdentifier(column.column_alias), column.column_order_dir);
    return;
  }

  if (column.column_name !== column.column_name_original) {
    addOrderWithNullsPosition(renderColumnExpression(column, tables), column.column_order_dir);
    return;
  }

  // 1) Handle aggregates without alias
  if (
    column.column_name === column.column_name_original &&
    column.column_aggregate &&
    column.column_aggregate.length > 0
  ) {
    const tableOrAlias = column.table_alias || column.table_name;
    const aggField = `${column.column_aggregate}(${quoteIdentifier(tableOrAlias)}.${quoteIdentifier(column.column_name)})`;
    addOrderWithNullsPosition(aggField, column.column_order_dir);
    return;
  }

  // 2) Handle single-line functions without alias
  if (column.column_single_line_function && column.column_single_line_function.length > 0) {
    const tableOrAlias = _.isEmpty(column.table_alias) ? column.table_name : column.table_alias;

    // Check if column_name is an expression
    if (isExpression(column.column_name)) {
      // For expressions, don't use quoteIdentifier on the column part and don't prepend table name
      const wrappedField = `${column.column_single_line_function}(${column.column_name})`;
      addOrderWithNullsPosition(wrappedField, column.column_order_dir);
    } else {
      // For regular column names, use quoteIdentifier
      const baseExpression = `${quoteIdentifier(tableOrAlias)}.${quoteIdentifier(column.column_name)}`;
      const wrappedField = `${column.column_single_line_function}(${baseExpression})`;
      addOrderWithNullsPosition(wrappedField, column.column_order_dir);
    }
    return;
  }

  // 3) No aggregate, no single-line function → fallback to alias or table.column
  if (_.isEmpty(column.column_alias)) {
    // Check if column_name is an expression
    if (isExpression(column.column_name)) {
      // For expressions, don't prepend table name
      addOrderWithNullsPosition(column.column_name, column.column_order_dir);
    } else {
      // Use table alias if present, else table_name
      const tableOrAlias = _.isEmpty(column.table_alias) ? column.table_name : column.table_alias;
      // For regular column names, use quoteIdentifier
      const orderColumn = `${quoteIdentifier(tableOrAlias)}.${quoteIdentifier(column.column_name)}`;
      addOrderWithNullsPosition(orderColumn, column.column_order_dir);
    }
  } else {
    addOrderWithNullsPosition(quoteIdentifier(column.column_alias), column.column_order_dir);
  }
};

/**
 * Replaces column names in an expression with their fully qualified versions
 * @param expression The expression containing column names
 * @param tables Array of tables with their columns
 * @returns The expression with qualified column names
 */
const replaceColumnNamesWithQualified = (expression: string, tables: QueryTableType[]) => {
  // Get all column names from all tables in the query
  const allColumns = tables.flatMap((table) =>
    table.columns.map((col) => ({
      name: col.column_name,
      table: table.table_name,
      tableAlias: table.table_alias,
    })),
  );

  const columnNames = allColumns
    .map((column) => column.name)
    .filter((name, index, names) => Boolean(name) && names.indexOf(name) === index)
    .sort((left, right) => right.length - left.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const columnPattern = columnNames.length ? new RegExp(`\\b(${columnNames.join('|')})\\b`, 'gi') : null;

  if (!columnPattern) return expression;

  const qualifyColumns = (text: string) =>
    text.replace(columnPattern, (match) => {
      const columnInfo = allColumns.find((column) => column.name.toLowerCase() === match.toLowerCase());
      if (!columnInfo) return match;

      const tableRef = columnInfo.tableAlias || columnInfo.table;
      const columnReference = /[A-Z]/.test(match) ? `"${match.replace(/"/g, '""')}"` : quoteIdentifier(match);
      return `${quoteIdentifier(tableRef)}.${columnReference}`;
    });

  return expression
    .split(/('(?:''|[^'])*')/g)
    .map((part, index) => (index % 2 === 0 ? qualifyColumns(part) : part))
    .join('');
};

const renderColumnExpression = (column: QueryColumnType, tables: QueryTableType[]) => column.importedExpression
  ? column.column_name
  : replaceColumnNamesWithQualified(column.column_name, tables);

const renderWindowProjection = (column: QueryColumnType, tables: QueryTableType[]) => {
  const functionName = (column.window_function_name || column.column_aggregate || 'ROW_NUMBER').toUpperCase();
  if (!/^[A-Z_][A-Z0-9_]*$/.test(functionName)) {
    throw new Error(`Invalid window function name: ${functionName}`);
  }
  const source = column.column_name === '*' ? '*'
    : column.column_name !== column.column_name_original
      ? renderColumnExpression(column, tables)
      : `${quoteIdentifier(column.table_alias || column.table_name)}.${quoteIdentifier(column.column_name)}`;
  const defaultArguments: Record<string, string> = {
    ROW_NUMBER: '', RANK: '', DENSE_RANK: '', PERCENT_RANK: '', CUME_DIST: '',
    NTILE: '4', NTH_VALUE: `${source}, 1`,
  };
  const argument = column.window_function_arguments ?? defaultArguments[functionName] ?? source;
  const partition = column.window_partition_by ? `PARTITION BY ${column.window_partition_by}` : '';
  const order = column.window_order_by ? `ORDER BY ${column.window_order_by}` : '';
  const over = [partition, order, column.window_frame].filter(Boolean).join(' ');
  const filter = column.aggregate_filter ? ` FILTER (WHERE ${column.aggregate_filter})` : '';
  return { functionName, expression: `${functionName}(${argument})${filter} OVER (${over})` };
};

/**
 * Adds columns, aggregates, and functions to a SELECT query
 * Handles:
 * - Regular columns
 * - Aliased columns
 * - Aggregate functions
 * - Scalar functions
 * - DISTINCT ON clauses
 * - GROUP BY clauses for aggregates
 * - Special '*' column to select all columns from a table
 * @param data The query configuration object
 * @param query The squel query object to modify
 * @param queries Array of all queries (for subquery support)
 * @param isSetQuery Whether this query is part of a set operation
 */
const addColumnsToQuery = (
  data: QueryType,
  query: squel.PostgresSelect,
  queries: QueryType[],
  isSetQuery?: boolean,
) => {
  const columns = _.cloneDeep(data.columns);

  const projections = new Set<string>();
  const addField = (expression: string, alias?: string) => {
    let field = expression;
    let key = JSON.stringify([field, alias || '']);
    // Squel deduplicates identical field/alias pairs. PostgreSQL keeps them.
    while (projections.has(key)) {
      if (field === '*' || field.endsWith('.*')) {
        throw new Error('Repeated wildcard projections are not supported by the canvas.');
      }
      field = `(${field})`;
      key = JSON.stringify([field, alias || '']);
    }
    projections.add(key);
    query.field(field, alias);
  };

  const addFieldWithAlias = (table: string, column: string, alias: string) => {
    addField(`${quoteIdentifier(table)}.${quoteIdentifier(column)}`, quoteIdentifier(alias));
  };

  const matchesIgnoreCase = (str: string, startIndex: number, pattern: string) =>
    str.slice(startIndex, startIndex + pattern.length).toUpperCase() === pattern.toUpperCase();

  /**
   * 2) tokenizeConditionString
   *    - Reads a condition string like "= 'test' OR = 'test2'"
   *    - Ignores OR/AND inside quotes
   *    - Produces a token list, e.g.:
   *      [
   *        { type: 'TEXT', value: "= 'test'" },
   *        { type: 'OPERATOR', value: 'OR' },
   *        { type: 'TEXT', value: "= 'lala'" }
   *      ]
   */
  const tokenizeConditionString = (condition: string) => {
    const str = condition;
    const tokens = [];

    let quoteCharacter = '';
    let insideParens = 0; // Track nested parentheses
    let betweenAwaitingAnd = false;
    let current = '';
    let i = 0;

    while (i < str.length) {
      const char = str[i];

      if ((char === "'" || char === '"') && (!quoteCharacter || quoteCharacter === char)) {
        if (quoteCharacter && str[i + 1] === char) {
          current += char + char;
          i += 2;
          continue;
        }
        quoteCharacter = quoteCharacter ? '' : char;
        current += char;
        i += 1;
        continue;
      }

      // Track parentheses depth
      if (char === '(') {
        insideParens++;
        current += char;
        i += 1;
        continue;
      }
      if (char === ')') {
        insideParens--;
        current += char;
        i += 1;
        continue;
      }

      // Only check for operators if we're not inside quotes or parentheses
      if (!quoteCharacter && insideParens === 0) {
        if (matchesIgnoreCase(str, i, 'BETWEEN') &&
            (i === 0 || /\W/.test(str[i - 1])) && (i + 7 === str.length || /\W/.test(str[i + 7]))) {
          betweenAwaitingAnd = true;
          current += str.slice(i, i + 7);
          i += 7;
          continue;
        }
        // Check "OR"
        if (
          matchesIgnoreCase(str, i, 'OR') &&
          (i === 0 || /\W/.test(str[i - 1])) &&
          (i + 2 === str.length || /\W/.test(str[i + 2]))
        ) {
          // If we have accumulated some text, push it as TEXT
          if (current.trim().length > 0) {
            tokens.push({ type: 'TEXT', value: current.trim() });
          }
          current = ''; // reset

          // Push operator
          tokens.push({ type: 'OPERATOR', value: 'OR' });

          i += 2; // skip "OR"
          // Skip spaces
          while (i < str.length && /\s/.test(str[i])) {
            i += 1;
          }
          continue;
        }

        // Check "AND"
        if (
          matchesIgnoreCase(str, i, 'AND') &&
          (i === 0 || /\W/.test(str[i - 1])) &&
          (i + 3 === str.length || /\W/.test(str[i + 3]))
        ) {
          if (betweenAwaitingAnd) {
            betweenAwaitingAnd = false;
            current += str.slice(i, i + 3);
            i += 3;
            continue;
          }
          // If we have accumulated some text, push it
          if (current.trim().length > 0) {
            tokens.push({ type: 'TEXT', value: current.trim() });
          }
          current = ''; // reset

          // Push operator
          tokens.push({ type: 'OPERATOR', value: 'AND' });

          i += 3; // skip "AND"
          // Skip spaces
          while (i < str.length && /\s/.test(str[i])) {
            i += 1;
          }
          continue;
        }
      }

      // Default case: add char to current
      current += char;
      i += 1;
    }

    // End of string: push whatever remains as TEXT
    if (current.trim().length > 0) {
      tokens.push({ type: 'TEXT', value: current.trim() });
    }

    return tokens;
  };

  /**
   * 3) buildConditionString
   *    - Takes tokens from tokenizeConditionString
   *    - For each TEXT token, ensures "columnName = something"
   *      if there's an '=' present (with optional spaces).
   *    - Joins OPERATOR tokens ("OR"/"AND") in between.
   */
  const buildConditionString = (
    tokens: { type: string; value: string }[],
    columnName: string,
    queries: QueryType[],
  ): string => {
    let result = '';
    let hasOperator = false; // track if we've seen an OR/AND

    // If columnName is just a dot (.), treat it as empty
    const effectiveColumnName = columnName === '.' ? '' : columnName;

    if (tokens.length === 1 && tokens[0].type === 'TEXT') {
      const text = tokens[0].value.trim();
      if (text.startsWith('(') && text.endsWith(')')) {
        let depth = 0;
        let closesAtEnd = false;
        for (let index = 0; index < text.length; index += 1) {
          if (text[index] === '(') depth += 1;
          if (text[index] === ')') depth -= 1;
          if (depth === 0) {
            closesAtEnd = index === text.length - 1;
            break;
          }
        }
        const inner = text.slice(1, -1).trim();
        if (closesAtEnd && inner && !/^\(*\s*SELECT\b/i.test(inner)) {
          return `(${buildConditionString(tokenizeConditionString(inner), columnName, queries)})`;
        }
      }
    }

    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];

      if (token.type === 'TEXT') {
        const textVal = token.value.trim();

        // Check for query references like {Query Name}
        const queryRefRegex = /\{([^{}]+)\}/g;
        let modifiedText = textVal;
        let foundQueryRef = false;

        // Process any query references in the text value
        modifiedText = textVal.replace(queryRefRegex, (match, queryName) => {
          foundQueryRef = true;

          // Find the referenced query (case-insensitive)
          const referencedQuery = queries.find((q) => q.queryName.toLowerCase() === queryName.trim().toLowerCase());

          if (referencedQuery) {
            // Build the referenced query (removing trailing semicolon)
            const subquerySql = buildQuery({ data: referencedQuery, queries }).slice(0, -1);
            // Don't add extra parentheses if the subquery already has them
            return subquerySql.startsWith('(') && subquerySql.endsWith(')') ? subquerySql : `(${subquerySql})`;
          }

          // If query not found, keep the original reference
          return match;
        });

        // If no query references were found, process as normal
        if (!foundQueryRef) {
          // Special handling for subqueries (starting with IN, EXISTS, etc.)
          const subqueryMatch = textVal.match(/^(IN|EXISTS|NOT\s+EXISTS|NOT\s+IN)\s*(\(SELECT[\s\S]*\))/i);
          if (subqueryMatch) {
            const [, operator, subquery] = subqueryMatch;
            const requiresColumn = !/^(?:NOT\s+)?EXISTS$/i.test(operator);
            result +=
              effectiveColumnName && requiresColumn
                ? `${effectiveColumnName} ${operator} ${subquery}`
                : `${operator} ${subquery}`;
          } else {
            // Check for other operators at the start
            const operatorMatch = textVal.match(/^(>=|<=|<>|!=|=|LIKE|>|<)\s*(.*)/i);
            if (operatorMatch) {
              const [, operator, rightSide] = operatorMatch;
              result += effectiveColumnName
                ? `${effectiveColumnName} ${operator} ${rightSide}`
                : `${operator} ${rightSide}`;
            } else {
              // If text doesn't start with the column name (exact match), insert it
              const startsWithQualifiedColumn = /^[\w".]+\.[\w"]+\s/.test(textVal);
              const startsWithNotExists = /^NOT\s+EXISTS\b/i.test(textVal);
              if (
                !startsWithQualifiedColumn &&
                !startsWithNotExists &&
                !textVal.startsWith(effectiveColumnName + ' ') &&
                !textVal.startsWith(effectiveColumnName + '.')
              ) {
                result += effectiveColumnName ? `${effectiveColumnName} ${textVal}` : textVal;
              } else {
                result += textVal;
              }
            }
          }
        } else {
          // Query reference was found and processed
          // If text starts with '{', default operator is '='
          if (textVal.startsWith('{')) {
            result += effectiveColumnName ? `${effectiveColumnName} = ${modifiedText}` : `= ${modifiedText}`;
          } else {
            // Extract everything before the first '{' as the operator
            const parts = textVal.split('{');
            const operator = parts[0].trim();

            // Rebuild the modifiedText without the operator
            const rightSide = modifiedText.substring(operator.length);
            const requiresColumn = !/^(?:NOT\s+)?EXISTS$/i.test(operator);

            result +=
              effectiveColumnName && requiresColumn
                ? `${effectiveColumnName} ${operator} ${rightSide}`
                : `${operator} ${rightSide}`;
          }
        }
      } else if (token.type === 'OPERATOR') {
        hasOperator = true; // we found an OR/AND
        result += ` ${token.value} `;
      }
    }

    return hasOperator ? result.trim().replace(/\s+(AND|OR)(?:\s+NOT)?\s*$/i, '') : result.trim();
  };

  /**
   * 4) parseFilterCondition
   *    - The main function that combines tokenizeConditionString + buildConditionString.
   *    - For a raw condition like "= 'test' OR = 'test2'", it returns "table.col = 'test' OR table.col = 'test2'".
   *    - Now also supports query references like "IN {Query Name}" which get replaced with subqueries.
   */
  const parseFilterCondition = (condition: string, columnName: string, queries: QueryType[]) => {
    const normalizedCondition = condition
      .trim()
      .replace(/^(?:(?:AND|OR)(?:\s+NOT)?\s*)+/i, '')
      .replace(/(?:\s+(?:AND|OR)(?:\s+NOT)?)+\s*$/i, '');
    const tokens = tokenizeConditionString(normalizedCondition);
    return buildConditionString(tokens, columnName, queries);
  };

  /**
   * 5) buildFilters
   *    - For each row index i, gather conditions for all columns and join with "AND".
   *    - Then join each row with "OR".
   *    - Aggregate columns go to HAVING, otherwise WHERE.
   */
  const buildFilters = (columns: QueryColumnType[] = [], queries: QueryType[] = []) => {
    if (!Array.isArray(columns)) {
      return { where: '', having: '' };
    }

    const getColumnReference = (column: QueryColumnType) => {
      const { table_name = '', column_name = '', table_alias = '' } = column;
      if (column.unqualifiedProjection) return quoteIdentifier(column_name);
      if (column.column_name !== column.column_name_original) {
        return renderColumnExpression(column, data.tables);
      }
      if (/[+\-*/||]/.test(column_name)) {
        return `${quoteIdentifier(table_alias || table_name)}.${column_name}`;
      }
      return `${quoteIdentifier(table_alias || table_name)}.${quoteIdentifier(column_name)}`;
    };

    const legacyFilterColumns = columns.filter((column) => column.column_filter?.trim());
    if (legacyFilterColumns.length > 0) {
      const buildLegacyClause = (filters: QueryColumnType[]) =>
        filters
          .map((column, index) => {
            const columnReference = getColumnReference(column);
            const aggregateReference = column.column_aggregate
              ? `${column.column_aggregate}(${columnReference})`
              : columnReference;
            let condition = column.column_filter.replace(/:c/g, columnReference);
            const subquerySql = column.subquerySql?.trim();

            if (subquerySql && !/\{[^{}]+\}/.test(condition) && !/\(\s*SELECT\b/i.test(condition)) {
              const cleanSubquery = subquerySql.replace(/;\s*$/, '');
              const parenthesizedSubquery =
                cleanSubquery.startsWith('(') && cleanSubquery.endsWith(')') ? cleanSubquery : `(${cleanSubquery})`;
              condition = `${condition.trim()} ${parenthesizedSubquery}`;
            }

            if (column.column_aggregate) {
              condition = condition.split(columnReference).join(aggregateReference);
            }

            const predicate = parseFilterCondition(
              condition,
              column.column_aggregate ? aggregateReference : columnReference,
              queries,
            );
            const groupedPredicate = filters.length > 1 && /\s+OR\s+/i.test(predicate) ? `(${predicate})` : predicate;
            if (index === 0) {
              return groupedPredicate;
            }

            const previousFilter = filters[index - 1];
            const trailingOperand = previousFilter.column_filter.match(/\s+((?:AND|OR)(?:\s+NOT)?)\s*$/i)?.[1];
            const connector = previousFilter.column_filter_operand?.trim() || trailingOperand || 'AND';
            return `${connector} ${groupedPredicate}`;
          })
          .join(' ')
          .trim();

      const whereFilters = legacyFilterColumns.filter((column) => !column.filter_as_having && !column.column_aggregate);
      const havingFilters = legacyFilterColumns.filter((column) => column.filter_as_having || column.column_aggregate);
      return {
        where: whereFilters.length > 0 ? buildLegacyClause(whereFilters) : '',
        having: havingFilters.length > 0 ? buildLegacyClause(havingFilters) : '',
      };
    }

    // Figure out how many 'rows' of conditions we have
    const maxConditionsLength = Math.max(
      ...columns.map((col) => (Array.isArray(col.column_conditions) ? col.column_conditions.length : 0)),
      0,
    );

    const whereClauses = [];
    const havingClauses = [];

    for (let i = 0; i < maxConditionsLength; i += 1) {
      const rowWhere: string[] = [];
      const rowHaving: string[] = [];

      columns.forEach((column) => {
        const { column_aggregate = '' } = column;
        const conditionArr = column.column_conditions || [];
        let condition = conditionArr[i];
        const subquerySql = column.subquerySql?.trim();

        if (
          subquerySql &&
          condition?.trim() &&
          !conditionArr.slice(0, i).some((previousCondition) => previousCondition.trim()) &&
          !/\{[^{}]+\}/.test(condition) &&
          !/\(\s*SELECT\b/i.test(condition)
        ) {
          const cleanSubquery = subquerySql.replace(/;\s*$/, '');
          const parenthesizedSubquery =
            cleanSubquery.startsWith('(') && cleanSubquery.endsWith(')') ? cleanSubquery : `(${cleanSubquery})`;
          condition = `${condition.trim()} ${parenthesizedSubquery}`;
        }

        if (condition && condition.trim() !== '') {
          if (column.fullPredicate) {
            (column.filter_as_having ? rowHaving : rowWhere).push(condition.trim());
            return;
          }
          // Build a fully qualified column reference
          const isRawExpression = column.column_name !== column.column_name_original;
          const colRef = getColumnReference(column);

          // Explicit HAVING filters and aggregate filters belong in HAVING.
          if (column.filter_as_having || column_aggregate) {
            const aggRef = isRawExpression ? colRef : `${column_aggregate}(${colRef})`;
            if (column_aggregate) {
              condition = condition.split(colRef).join(aggRef);
            }
            rowHaving.push(parseFilterCondition(condition, column_aggregate ? aggRef : colRef, queries));
          } else {
            // Otherwise, normal WHERE
            rowWhere.push(parseFilterCondition(condition, colRef, queries));
          }
        }
      });

      // Join conditions in the same row with AND
      if (rowWhere.length > 0) {
        const whereClause =
          rowWhere.length > 1
            ? rowWhere.map((clause) => (/\s+OR\s+/i.test(clause) ? `(${clause})` : clause)).join(' AND ')
            : rowWhere[0];
        whereClauses.push(whereClause);
      }
      if (rowHaving.length > 0) {
        const havingClause =
          rowHaving.length > 1
            ? rowHaving.map((clause) => (/\s+OR\s+/i.test(clause) ? `(${clause})` : clause)).join(' AND ')
            : rowHaving[0];
        havingClauses.push(havingClause);
      }
    }

    const where =
      whereClauses.length > 1 ? whereClauses.map((clause) => `(${clause})`).join(' OR ') : whereClauses[0] || '';
    const having =
      havingClauses.length > 1 ? havingClauses.map((clause) => `(${clause})`).join(' OR ') : havingClauses[0] || '';

    return { where, having };
  };

  // Check if any column uses aggregation
  const hasAggregates = columns.some(
    (col) => !col.is_window_function && col.column_aggregate && col.column_aggregate.length > 0,
  );

  // Process columns for fields, orders, group by, etc.
  columns.forEach((column) => {
    if (column.display_in_query && column.selectLiteral !== undefined) {
      addField(column.selectLiteral, quoteIdentifier(column.column_alias));
    } else if (column.display_in_query && column.unqualifiedProjection) {
      const field = column.column_name === '*' ? '*' : quoteIdentifier(column.column_name);
      addField(field, quoteIdentifier(column.column_alias));
    } else if (column.display_in_query) {
      if (column.is_window_function) {
        const { functionName, expression } = renderWindowProjection(column, data.tables);
        const alias = column.column_alias ||
          (column.preserveWindowOutputName ? '' : `${functionName.toLowerCase()}_result`);
        addField(expression, quoteIdentifier(alias));
        return;
      }

      if (column.column_aggregate && column.column_aggregate_arguments !== undefined) {
        const functionName = column.column_aggregate.toUpperCase();
        if (!/^[A-Z_][A-Z0-9_]*$/.test(functionName)) {
          throw new Error(`Invalid aggregate function name: ${functionName}`);
        }
        const distinct = column.column_aggregate_distinct ? 'DISTINCT ' : '';
        const filter = column.aggregate_filter ? ` FILTER (WHERE ${column.aggregate_filter})` : '';
        const aggregateSql = `${functionName}(${distinct}${column.column_aggregate_arguments})${filter}`;
        if (column.column_alias) {
          addField(aggregateSql, quoteIdentifier(column.column_alias));
        } else {
          addField(aggregateSql);
        }
        return;
      }

      // Special case for the '*' column (select all columns from a table)
      if (column.column_name === '*') {
        const tableRef = column.table_alias || column.table_name;
        addField(`${quoteIdentifier(tableRef)}.*`);
        return;
      }

      // Generate automatic alias for aggregated or single line function columns if no alias is specified
      const hasInlineAlias = topLevelSqlTokens(sqlTokens(column.column_name)).some((token) => token.upper === 'AS');
      const autoAlias = hasInlineAlias ? '' : column.column_alias;

      if (autoAlias.length === 0) {
        if (column.table_alias.length === 0) {
          let field = column.column_name;

          // If the column name is different from original, it might be an expression
          if (column.column_name !== column.column_name_original) {
            field = renderColumnExpression(column, data.tables);
          } else {
            field = `${quoteIdentifier(column.table_name)}.${quoteIdentifier(field)}`;
          }

          if (column.column_name === column.column_name_original && column.column_aggregate.length > 0) {
            // Aggregate with alias: aggregate(table.column)
            const tableRef = column.table_alias || column.table_name;
            field = `${column.column_aggregate}(${quoteIdentifier(tableRef)}.${quoteIdentifier(column.column_name)})`;
            addField(field, quoteIdentifier(column.column_alias));
          } else if (column.column_single_line_function.length > 0) {
            field = `${column.column_single_line_function}(${quoteIdentifier(column.table_name)}.${quoteIdentifier(column.column_name)})`;
            if (autoAlias) {
              addField(field, quoteIdentifier(autoAlias));
            } else {
              addField(field);
            }
          } else {
            // If column name is modified, use it directly without table prefix
            if (column.column_name === column.column_name_original) {
              addFieldWithAlias(column.table_name, column.column_name, autoAlias);
            } else {
              if (autoAlias) {
                addField(field, quoteIdentifier(autoAlias));
              } else {
                addField(field);
              }
            }
          }
        } else {
          let field = column.column_name;

          // If the column name is different from original, it might be an expression
          if (column.column_name !== column.column_name_original) {
            field = renderColumnExpression(column, data.tables);
          } else {
            field = `${quoteIdentifier(column.table_alias)}.${quoteIdentifier(field)}`;
          }

          if (column.column_name === column.column_name_original && column.column_aggregate.length > 0) {
            // Aggregate with alias: aggregate(table.column)
            const tableRef = column.table_alias || column.table_name;
            field = `${column.column_aggregate}(${quoteIdentifier(tableRef)}.${quoteIdentifier(column.column_name)})`;
            addField(field, quoteIdentifier(column.column_alias));
          } else if (column.column_single_line_function.length > 0) {
            field = `${column.column_single_line_function}(${quoteIdentifier(column.table_alias)}.${quoteIdentifier(column.column_name)})`;
            if (autoAlias) {
              addField(field, quoteIdentifier(autoAlias));
            } else {
              addField(field);
            }
          } else {
            if (column.column_name === column.column_name_original) {
              addFieldWithAlias(column.table_alias, column.column_name, autoAlias);
            } else {
              if (autoAlias) {
                addField(field, quoteIdentifier(autoAlias));
              } else {
                addField(field);
              }
            }
          }
        }
      } else {
        let field = column.column_name;

        // If the column name is different from original, it might be an expression
        if (column.column_name !== column.column_name_original) {
          field = renderColumnExpression(column, data.tables);
        } else {
          const tableRef = column.table_alias || column.table_name;
          field = `${quoteIdentifier(tableRef)}.${quoteIdentifier(field)}`;
        }

        if (column.column_name === column.column_name_original && column.column_aggregate.length > 0) {
          // Aggregate with alias: aggregate(table.column)
          const tableRef = column.table_alias || column.table_name;
          field = `${column.column_aggregate}(${quoteIdentifier(tableRef)}.${quoteIdentifier(column.column_name)})`;
          addField(field, quoteIdentifier(column.column_alias));
        } else if (column.column_single_line_function.length > 0) {
          const tableRef = column.table_alias || column.table_name;
          field = `${column.column_single_line_function}(${quoteIdentifier(tableRef)}.${quoteIdentifier(column.column_name)})`;
          addField(field, quoteIdentifier(autoAlias));
        } else {
          if (column.column_name === column.column_name_original) {
            const tableRef = column.table_alias || column.table_name;
            addFieldWithAlias(tableRef, column.column_name, autoAlias);
          } else {
            addField(field, quoteIdentifier(autoAlias));
          }
        }
      }
    }

    // If we have aggregates, automatically add group by for non-aggregated displayed columns
    if (
      column.column_group_by ||
      (!data.explicitGrouping && hasAggregates && column.display_in_query && (!column.column_aggregate || column.column_aggregate.length === 0))
    ) {
      const tableOrAlias = column.table_alias || column.table_name;
      let groupByExpr;

      if (column.column_name !== column.column_name_original) {
        groupByExpr = renderColumnExpression(column, data.tables);
      } else if (column.column_single_line_function.length > 0) {
        // Use the function expression directly
        groupByExpr = `${column.column_single_line_function}(${quoteIdentifier(tableOrAlias)}.${quoteIdentifier(column.column_name)})`;
      } else if (column.column_alias.length > 0) {
        groupByExpr = quoteIdentifier(column.column_alias);
      } else {
        groupByExpr = `${quoteIdentifier(tableOrAlias)}.${quoteIdentifier(column.column_name)}`;
      }

      query.group(groupByExpr);
    }
  });

  // Add order by here only when Don't have sets
  if ((data.sets.length === 0 && !isSetQuery) || data.parenthesizedSetOperand) {
    // Handle ordering separately, sorted by column_order_nr
    columns
      // First filter to keep only columns that should be in ORDER BY (where column_order is true)
      .filter((column) => column.column_order)
      // Then sort those columns by their order_nr
      .sort((a, b) => {
        // Convert column_order_nr to number for sorting, defaulting to MAX_SAFE_INTEGER for nulls
        // This ensures columns without a specific order number appear last
        const aOrder = typeof a.column_order_nr === 'number' ? a.column_order_nr : Number.MAX_SAFE_INTEGER;
        const bOrder = typeof b.column_order_nr === 'number' ? b.column_order_nr : Number.MAX_SAFE_INTEGER;
        return aOrder - bOrder;
      })
      // Then add each column to the query's ORDER BY clause
      .forEach((column) => {
        addOrder(column, query, data.tables);
      });
  }

  // Build and apply the WHERE and HAVING clauses
  const { where, having } = buildFilters(columns, queries);
  if (where) {
    query.where(where);
  }
  if (having) {
    query.having(having);
  }
};

/**
 * Processes and adds JOIN clauses to a query using the traditional method
 * Supports all PostgreSQL join types:
 * - INNER JOIN
 * - LEFT JOIN
 * - RIGHT JOIN
 * - FULL OUTER JOIN
 * - CROSS JOIN
 * @param data The query configuration object
 * @param query The squel query object to modify
 */
const addJoinsToQuery = (data: QueryType, query: squel.PostgresSelect) => {
  const joins = _.cloneDeep(data.joins);
  const mainTable = data.tables[0] ?? null;

  const addJoin = (joinObj: JoinType, on: string, joinFn: JoinMixin['join']) => {
    // If the main table is in the join, make sure it's always used in the FROM clause (not the JOIN)
    if (
      mainTable &&
      joinObj.main_table.table_schema === mainTable.table_schema &&
      joinObj.main_table.table_name === mainTable.table_name
    ) {
      return;
    }

    const tableName = formatTableReference(joinObj.main_table);
    const tableAlias = formatSourceAlias(joinObj.main_table) || undefined;

    joinFn(tableName, tableAlias, on);
  };

  // Group joins by their main table and secondary table
  const groupedJoins: { [key: string]: JoinType[] } = {};

  joins.forEach((joinObj) => {
    if (!_.isEmpty(joinObj.main_table.table_name)) {
      const conditions = joinObj.conditions || [];
      conditions.forEach((condition) => {
        if (!_.isEmpty(condition.secondary_table.table_name)) {
          // If we have a join where main table equals secondary table (without different aliases), skip it
          if (
            joinObj.main_table.table_schema === condition.secondary_table.table_schema &&
            joinObj.main_table.table_name === condition.secondary_table.table_name &&
            joinObj.main_table.table_alias === condition.secondary_table.table_alias
          ) {
            return;
          }

          let key;
          if (condition.secondary_table.id === mainTable?.id) {
            key = `${condition.secondary_table.table_name}_${joinObj.main_table.table_name}`;
          } else {
            key = `${joinObj.main_table.table_name}_${condition.secondary_table.table_name}`;
          }

          if (!groupedJoins[key]) {
            groupedJoins[key] = [];
          }
          groupedJoins[key].push(joinObj);
        }
      });
    }
  });

  // Process each group of joins
  Object.keys(groupedJoins).forEach((key) => {
    const joinGroup = groupedJoins[key];
    if (joinGroup.length > 0) {
      const templateJoin = joinGroup[0];
      const allConditions: string[] = [];

      joinGroup.forEach((joinObj) => {
        const conditions = joinObj.conditions || [];
        conditions.forEach((condition) => {
          if (
            !_.isEmpty(condition.main_column) &&
            !_.isEmpty(condition.secondary_column) &&
            !_.isEmpty(condition.secondary_table.table_name) &&
            condition.secondary_table.table_name === templateJoin.conditions[0].secondary_table.table_name
          ) {
            if (
              joinObj.main_table.table_schema === condition.secondary_table.table_schema &&
              joinObj.main_table.table_name === condition.secondary_table.table_name &&
              joinObj.main_table.table_alias === condition.secondary_table.table_alias
            ) {
              return;
            }

            const mainTable = joinObj.main_table.table_alias || joinObj.main_table.table_name;
            const secondaryTable = condition.secondary_table.table_alias || condition.secondary_table.table_name;

            const isSecondaryTableMain = condition.secondary_table.id === mainTable?.id;

            let conditionString = '';
            if (isSecondaryTableMain) {
              conditionString = `${quoteIdentifier(secondaryTable)}.${quoteIdentifier(condition.secondary_column)} = ${quoteIdentifier(mainTable)}.${quoteIdentifier(condition.main_column)}`;
            } else {
              conditionString = `${quoteIdentifier(mainTable)}.${quoteIdentifier(condition.main_column)} = ${quoteIdentifier(secondaryTable)}.${quoteIdentifier(condition.secondary_column)}`;
            }

            allConditions.push(conditionString);
          }
        });
      });

      const combinedOn = allConditions.join(' AND ');

      if (!_.isEmpty(combinedOn)) {
        if (templateJoin.main_table.id === mainTable?.id) {
          const secondaryTable = templateJoin.conditions[0]?.secondary_table;
          if (secondaryTable && !_.isEmpty(secondaryTable.table_name)) {
            const modifiedJoin = {
              ...templateJoin,
              main_table: secondaryTable,
            };
            switch (templateJoin.type) {
              case 'inner':
                addJoin(modifiedJoin, combinedOn, query.join);
                break;
              case 'right':
                addJoin(modifiedJoin, combinedOn, query.right_join);
                break;
              case 'left':
                addJoin(modifiedJoin, combinedOn, query.left_join);
                break;
              case 'outer':
                addJoin(modifiedJoin, combinedOn, query.outer_join);
                break;
              case 'cross':
                addJoin(modifiedJoin, combinedOn, query.cross_join);
                break;
              default:
                break;
            }
          }
        } else {
          switch (templateJoin.type) {
            case 'inner':
              addJoin(templateJoin, combinedOn, query.join);
              break;
            case 'right':
              addJoin(templateJoin, combinedOn, query.right_join);
              break;
            case 'left':
              addJoin(templateJoin, combinedOn, query.left_join);
              break;
            case 'outer':
              addJoin(templateJoin, combinedOn, query.outer_join);
              break;
            case 'cross':
              addJoin(templateJoin, combinedOn, query.cross_join);
              break;
            default:
              break;
          }
        }
      }
    }
  });
};

/**
 * Processes and adds JOIN clauses to a query using drag-and-drop interface data
 * Provides a more intuitive way to build joins based on visual relationships
 * between tables. Handles complex join scenarios and prevents circular references.
 * @param data The query configuration object
 * @param query The squel query object to modify
 */
const addJoinsToQueryByDragAndDrop = (data: QueryType, query: squel.PostgresSelect) => {
  const joins = _.cloneDeep(data.joins);
  const mainTable = data.tables[0] ?? null;

  const usedTables = new Set<string>();

  const getTableKey = (table: { table_schema: string; table_name: string; table_alias?: string }) =>
    `${table.table_schema}.${table.table_name}.${table.table_alias || ''}`;

  const markTableAsUsed = (table: { table_schema: string; table_name: string; table_alias?: string }) => {
    usedTables.add(getTableKey(table));
  };

  const isTableUsed = (table: { table_schema: string; table_name: string; table_alias?: string }) =>
    usedTables.has(getTableKey(table));

  if (mainTable) {
    markTableAsUsed(mainTable);
  }

  const getJoinFunction = (type: string): JoinMixin['join'] => {
    switch (type) {
      case 'inner':
        return query.join;
      case 'left':
        return query.left_join;
      case 'right':
        return query.right_join;
      case 'outer':
        return query.outer_join;
      case 'cross':
        return query.cross_join;
      default:
        return query.join;
    }
  };

  // Dependency-aware ordering of joins
  const orderedJoins: JoinType[] = [];
  const crossJoinsWithoutConditions = joins.filter((join) => join.type === 'cross' && join.conditions.length === 0);
  crossJoinsWithoutConditions.forEach((join) => {
    const table = join.main_table as QueryTableType;
    if (table.table_name && !isTableUsed(table)) {
      query.cross_join(formatTableReference(table), formatSourceAlias(table) || undefined);
      markTableAsUsed(table);
    }
  });
  const remaining = joins.filter((join) => !crossJoinsWithoutConditions.includes(join));
  const maxTries = joins.length * 2;
  let tries = 0;

  while (remaining.length && tries < maxTries) {
    for (let i = 0; i < remaining.length; i++) {
      const join = remaining[i];
      const mainUsed = isTableUsed(join.main_table);
      const secondaryUsed = join.conditions.some((cond) => isTableUsed(cond.secondary_table));

      if (mainUsed || secondaryUsed) {
        orderedJoins.push(join);
        remaining.splice(i, 1);
        i--;
      }
    }
    tries++;
  }

  if (remaining.length) {
    console.warn('Unresolved join ordering issue:', remaining);
    orderedJoins.push(...remaining);
  }

  // Merge joins by involved tables (sorted for order-agnostic merge)
  const mergedJoins: Record<string, { join: JoinType; conditions: string[] }> = {};

  orderedJoins.forEach((join) => {
    const involvedTables = [
      getTableKey(join.main_table),
      ...join.conditions.map((cond) => getTableKey(cond.secondary_table)),
    ]
      .sort()
      .join('::'); // Sort to avoid order dependency

    const key = involvedTables + `::${join.type}`;

    if (!mergedJoins[key]) {
      mergedJoins[key] = { join, conditions: [] };
    }

    join.conditions.forEach((cond) => {
      const mainTableAlias = cond.main_table.table_alias || cond.main_table.table_name;
      const secondaryTableAlias = cond.secondary_table.table_alias || cond.secondary_table.table_name;
      const conditionStr = `${quoteIdentifier(mainTableAlias)}.${quoteIdentifier(cond.main_column)} ${cond.operator || '='} ${quoteIdentifier(secondaryTableAlias)}.${quoteIdentifier(cond.secondary_column)}`;
      mergedJoins[key].conditions.push(conditionStr);
    });
    if (join.additionalOn?.trim()) mergedJoins[key].conditions.push('(' + join.additionalOn.trim() + ')');
  });

  // Apply joins correctly!
  Object.values(mergedJoins).forEach(({ join, conditions }) => {
    const firstCondition = join.conditions[0];
    if (!firstCondition) {
      console.warn('Skipping join because no conditions found:', join);
      return;
    }

    const mainTableKey = getTableKey(join.main_table);
    const secondaryTableKeys = join.conditions.map((cond) => getTableKey(cond.secondary_table));

    const allSecondaryUsed = secondaryTableKeys.every((key) => usedTables.has(key));
    const mainUsed = usedTables.has(mainTableKey);

    let joinTarget;

    if (mainUsed && !allSecondaryUsed) {
      joinTarget = join.conditions[0].secondary_table;
    } else if (!mainUsed && allSecondaryUsed) {
      joinTarget = join.main_table;
    } else if (!mainUsed && !allSecondaryUsed) {
      // Pick secondary by default (or adjust this logic if needed)
      joinTarget = join.conditions[0].secondary_table;
    } else {
      // This used to skip, but now we allow the join (to avoid deadlocks):
      console.warn('Both sides seem used, but join might still be needed (alias collision or complex logic):', join);
      return; // <-- This prevents duplicate joins!
    }

    const joinAlias = formatSourceAlias(joinTarget) || undefined;
    const joinRef = formatTableReference(joinTarget);

    const joinFn = getJoinFunction(join.type);
    const onCondition = conditions.join(' AND ');

    joinFn(joinRef, joinAlias, onCondition);
    markTableAsUsed(joinTarget);
  });
};

/**
 * Builds and adds set operations (UNION, INTERSECT, EXCEPT) to a query
 * Supports both regular and ALL variants of set operations
 * @param data The query configuration object
 * @param queries Array of all queries for subquery resolution
 * @returns The complete set operation SQL string
 */
export const buildSetOperandSql = (set: SetType, queries: QueryType[]): string => {
  const subQuery = set.query || (set.subqueryId ? queries.find((query) => query.id === set.subqueryId) : undefined);
  if (!subQuery) return set.subquerySql.replace(/;\s*$/, '');
  const sql = buildQuery({ data: subQuery, queries, isSetQuery: !set.groupedOperand }).trim().replace(/;$/, '');
  return set.groupedOperand ? `(${sql})` : sql;
};

const buildSetQuery = (data: QueryType, queries: QueryType[]) => {
  const sets = _.cloneDeep(data.sets);
  let setQuery = '';

  sets.forEach((set) => {
    const cleanSubquerySql = buildSetOperandSql(set, queries);

    if (cleanSubquerySql) {
      switch (set.type) {
        case 'union': {
          setQuery += `\nUNION\n${cleanSubquerySql}`;
          break;
        }
        case 'unionall': {
          setQuery += `\nUNION ALL\n${cleanSubquerySql}`;
          break;
        }
        case 'intersect': {
          setQuery += `\nINTERSECT\n${cleanSubquerySql}`;
          break;
        }
        case 'intersectall': {
          setQuery += `\nINTERSECT ALL\n${cleanSubquerySql}`;
          break;
        }
        case 'except': {
          setQuery += `\nEXCEPT\n${cleanSubquerySql}`;
          break;
        }
        case 'exceptall': {
          setQuery += `\nEXCEPT ALL\n${cleanSubquerySql}`;
          break;
        }
        default:
          break;
      }
    }
  });

  return setQuery;
};

/**
 * Adds tables to the FROM clause of a query
 * Handles both simple table references and complex join scenarios
 * @param data The query configuration object
 * @param query The squel query object to modify
 * @param queries Array of all queries for subquery support
 */
const formatSourceAlias = (table: QueryTableType) => {
  const alias = quoteIdentifier(table.table_alias);
  return alias && table.table_alias_columns?.length
    ? `${alias}(${table.table_alias_columns.map(quoteIdentifier).join(', ')})`
    : alias;
};

const addTablesToQuery = (data: QueryType, query: squel.PostgresSelect, queries: QueryType[]) => {
  const usingJoin = data.joins.find((join) => join.natural || join.usingColumns?.length);
  if (usingJoin?.usingColumns) {
    const [left, right] = data.tables;
    const keywords: Record<string, string> = {
      inner: 'INNER JOIN', left: 'LEFT JOIN', right: 'RIGHT JOIN', outer: 'OUTER JOIN',
    };
    const keyword = keywords[usingJoin.type];
    if (data.tables.length !== 2 || data.joins.length !== 1 || !keyword ||
        usingJoin.conditions.length !== usingJoin.usingColumns.length ||
        usingJoin.conditions.some((condition, i) =>
          condition.main_table.id !== left.id || condition.secondary_table.id !== right.id ||
          condition.main_column !== usingJoin.usingColumns?.[i] ||
          condition.secondary_column !== usingJoin.usingColumns?.[i])) {
      throw new Error('Cannot generate the edited JOIN USING without changing its meaning.');
    }
    const formatSource = (table: QueryTableType) => (
      `${formatTableReference(table)}${table.table_alias ? ` AS ${formatSourceAlias(table)}` : ''}`
    );
    const joinSql = (usingJoin.natural ? 'NATURAL ' : '') + keyword;
    const usingSql = usingJoin.natural ? '' : ' USING (' + usingJoin.usingColumns.map(quoteIdentifier).join(', ') + ')';
    query.from(formatSource(left) + ' ' + joinSql + ' ' + formatSource(right) + usingSql);
    return;
  }
  const addTable = (table: QueryTableType) => {
    if (table.derivedQuery) {
      const subquery = buildQuery({ data: table.derivedQuery, queries }).trim().replace(/;$/, '');
      query.from(`(${subquery})`, formatSourceAlias(table));
      return;
    }
    if (table.table_type === 'CTE') {
      const cteName = quoteIdentifier(table.table_name);
      if (_.isEmpty(table.table_alias)) {
        query.from(cteName);
      } else {
        query.from(cteName, formatSourceAlias(table));
      }
      return;
    }

    if (_.isEmpty(table.table_alias)) {
      query.from(formatTableReference(table));
    } else {
      query.from(formatTableReference(table), formatSourceAlias(table));
    }
  };

  if (data.tables.length > 0) {
    const tables = _.cloneDeep(data.tables);

    if (_.isEmpty(data.joins)) {
      tables.forEach((table) => {
        addTable(table);
      });
    } else {
      addTable(tables[0]);
      if (data.isDragAndDrop) {
        addJoinsToQueryByDragAndDrop(data, query);
      } else {
        addJoinsToQuery(data, query);
      }
      buildSetQuery(data, queries);
    }
  }
};

const getQueryForSql = (data: QueryType): QueryType => {
  const activeTab = data.activeTab || 'main';
  if (activeTab === 'main' || !data.mainQueryBackup) {
    return data;
  }

  const activeWorkspace = _.omit(data, ['ctes', 'activeTab', 'mainQueryBackup']);
  const ctes = (data.ctes || []).map((cte) => cte.id === activeTab || cte.name === activeTab
    ? { ...cte, query: { ...cte.query, ...activeWorkspace } }
    : cte);

  return {
    ...data.mainQueryBackup,
    ctes,
  };
};

export const renderRecursiveCteClauses = (cte: CTEType): string[] => {
  const clauses: string[] = [];
  if (cte.search) {
    const { order, columns, output } = cte.search;
    clauses.push('SEARCH ' + order + ' FIRST BY ' + columns.map(quoteIdentifier).join(', ') +
      ' SET ' + quoteIdentifier(output));
  }
  if (cte.cycle) {
    const { columns, mark, path, markValues } = cte.cycle;
    clauses.push('CYCLE ' + columns.map(quoteIdentifier).join(', ') + ' SET ' + quoteIdentifier(mark) +
      (markValues ? ' TO ' + markValues.cycle + ' DEFAULT ' + markValues.normal : '') +
      ' USING ' + quoteIdentifier(path));
  }
  return clauses;
};

const buildWithClause = (data: QueryType, queries: QueryType[]): string => {
  const definitions = (data.ctes || []).filter((cte) => cte?.name?.trim() && (
    cte.query?.tables?.length || cte.query?.columns?.some((column) => column.display_in_query)
  ));
  if (!definitions.length) return '';
  const recursive = data.withRecursive || definitions.some((cte) => cte.recursive);
  const parts = definitions.map((cte) => {
    const body = buildQuery({ data: cte.query, queries }).trim().replace(/;$/, '');
    const indented = body.split('\n').map((line) => '  ' + line).join('\n');
    const names = cte.columnAliases?.length ? '(' + cte.columnAliases.map(quoteIdentifier).join(', ') + ')' : '';
    const modifier = cte.materialization ? ' ' + cte.materialization : '';
    const clauses = renderRecursiveCteClauses(cte);
    return quoteIdentifier(cte.name.trim()) + names + ' AS' + modifier + ' (\n' + indented + '\n)' +
      (clauses.length ? '\n' + clauses.join('\n') : '');
  });
  return (recursive ? 'WITH RECURSIVE ' : 'WITH ') + parts.join(',\n') + '\n';
};

/**
 * Main query builder function that orchestrates the creation of a complete SELECT query
 * @param data The query configuration object
 * @param queries Array of all queries for subquery support
 * @param isSetQuery Whether this query is part of a set operation
 * @returns The complete SQL query string
 */
export const buildQuery = ({
  data,
  queries,
  isSetQuery,
}: {
  data: QueryType;
  queries: QueryType[];
  isSetQuery?: boolean;
}): string => {
  const queryData = getQueryForSql(data);
  if (queryData.queryType === 'INSERT') return buildInsertQuery(queryData);
  if (queryData.queryType === 'UPDATE') return buildWithClause(queryData, queries) + buildUpdateQuery(queryData);
  if (queryData.queryType === 'DELETE') return buildDeleteQuery(queryData);
  const query = squelPostgres.select({
    useAsForTableAliasNames: true,
    fieldAliasQuoteCharacter: '',
    tableAliasQuoteCharacter: '',
    nameQuoteCharacter: '"',
    separator: '\n',
  });

  if (queries) {
    addColumnsToQuery(queryData, query, queries, isSetQuery);
  }

  const distinctOnColumns = queryData.columns.filter((column) => column.column_distinct_on);
  if (distinctOnColumns.length > 0) {
    distinctOnColumns.forEach((column) => {
      const distinctExpression =
        column.column_name !== column.column_name_original
          ? renderColumnExpression(column, queryData.tables)
          : `${quoteIdentifier(column.table_alias || column.table_name)}.${quoteIdentifier(column.column_name)}`;
      query.distinct(distinctExpression);
    });
  } else if (queryData.distinct) {
    query.distinct();
  }

  addTablesToQuery(queryData, query, queries);

  const setQueryString = buildSetQuery(queryData, queries).replace(/;$/, '');
  const paginate = (sql: string, limit: number | null, offset: number, withTies = false) => {
    const offsetClause = offset ? ` OFFSET ${offset}` : '';
    const limitClause = limit !== null && limit >= 0
      ? `\nFETCH FIRST ${limit} ROWS ${withTies ? 'WITH TIES' : 'ONLY'}`
      : '';
    return `${sql}${offsetClause}${limitClause}`;
  };
  const localLimit = queryData.limit ? queryData.limitValue : null;
  let mainSelectSql;
  if (queryData.setResult || queryData.parenthesizedSetOperand) {
    const firstOperand = queryData.parenthesizedSetOperand
      ? `(${paginate(query.toString(), localLimit, queryData.offset || 0, queryData.withTies)})`
      : query.toString();
    const compound = firstOperand + setQueryString;
    const tail = queryData.setResult;
    const order = queryData.parenthesizedSetOperand
      ? tail?.orderBy.length ? `\nORDER BY ${tail.orderBy.join(', ')}` : ''
      : addOrderByForSetQuery([queryData]);
    const limit = queryData.parenthesizedSetOperand ? tail?.limit ?? null : localLimit;
    const offset = queryData.parenthesizedSetOperand ? tail?.offset ?? 0 : queryData.offset || 0;
    mainSelectSql = `${paginate(compound + order, limit, offset, (queryData.parenthesizedSetOperand ? tail?.withTies : queryData.withTies))};`;
  } else {
    const order = setQueryString ? addOrderByForSetQuery(queries) : '';
    mainSelectSql = `${paginate(query.toString() + setQueryString + order, localLimit, queryData.offset || 0, queryData.withTies)};`;
  }

  return (buildWithClause(queryData, queries) + mainSelectSql).replace(/\bOUTER JOIN\b/g, 'FULL OUTER JOIN');
};

export const buildActiveQuerySql = (data: QueryType, queries: QueryType[]): string => {
  const activeQuery =
    data.activeTab && data.activeTab !== 'main'
      ? {
          ...data,
          activeTab: 'main',
          ctes: data.ctes?.find((cte) => cte.id === data.activeTab || cte.name === data.activeTab)?.query.ctes || [],
          mainQueryBackup: null,
        }
      : data;
  return buildQuery({ data: activeQuery, queries });
};

export const buildCtePreviewSql = (data: QueryType, queries: QueryType[]): string => {
  const activeTab = data.activeTab || 'main';
  const activeIndex = (data.ctes || []).findIndex((cte) => cte.id === activeTab || cte.name === activeTab);
  if (activeIndex < 0) {
    throw new Error(`Cannot build CTE preview SQL: active CTE "${activeTab}" was not found.`);
  }

  const ctes = data.ctes || [];
  const activeWorkspace = _.omit(data, ['ctes', 'activeTab', 'mainQueryBackup']);
  const priorCtes = ctes.slice(0, activeIndex);
  const activeCte = ctes[activeIndex];
  if (activeCte.recursive) {
    const preview = { ...activeWorkspace, ctes: [...priorCtes, { ...activeCte, query: {
      ...activeCte.query, ...activeWorkspace, activeTab: 'main', mainQueryBackup: null,
    } }] };
    return buildWithClause(preview, queries) + 'SELECT * FROM ' + quoteIdentifier(activeCte.name) + ' LIMIT 50;';
  }
  const previewQuery = {
    ...activeWorkspace,
    activeTab: 'main',
    ctes: priorCtes,
    mainQueryBackup: null,
    limit: true,
    limitValue: data.limit && data.limitValue ? Math.min(data.limitValue, 50) : 50,
    withTies: false,
  };

  return buildQuery({ data: previewQuery, queries });
};

/**
 * Adds ORDER BY clauses for set operations
 * Handles ordering across multiple queries in a set operation
 * @param queries Array of all queries to process
 * @returns The ORDER BY clause SQL string
 */
const addOrderByForSetQuery = (queries: QueryType[]) => {
  const orderByClauses: string[] = [];

  queries.forEach((query) => {
    query.columns
      .filter((column) => column.column_order)
      .sort((a, b) => {
        const aOrder = typeof a.column_order_nr === 'number' ? a.column_order_nr : Number.MAX_SAFE_INTEGER;
        const bOrder = typeof b.column_order_nr === 'number' ? b.column_order_nr : Number.MAX_SAFE_INTEGER;
        return aOrder - bOrder;
      })
      .forEach((column) => {
        // For set queries, use just the column name or alias without table prefix
        const columnRef =
          column.column_alias.length > 0 ? quoteIdentifier(column.column_alias) : quoteIdentifier(column.column_name);

        const nullsPosition = column.column_nulls_position ? ` NULLS ${column.column_nulls_position}` : '';
        orderByClauses.push(`${columnRef} ${column.column_order_dir ? 'ASC' : 'DESC'}${nullsPosition}`);
      });
  });

  return orderByClauses.length > 0 ? `\nORDER BY ${orderByClauses.join(', ')}` : '';
};

/**
 * Builds filter conditions for WHERE and HAVING clauses
 * Supports complex conditions with AND/OR logic
 * @param data The query configuration object
 * @returns The WHERE clause SQL string
 */
const addFilterToQueryNew = (data: QueryType) => {
  const columns = _.cloneDeep(data.columns);

  let whereQuery = '';
  const filterList: { id: number; filter: string }[] = [];
  let filterLength = 0;

  if (columns[0]) {
    filterLength = columns[0].column_filters.length;
  }

  columns.forEach((column: QueryColumnType) => {
    column.column_filters.forEach((filter) => {
      if (filter.filter.length > 0 && !column.returningOnly) {
        filterList.push({
          id: filter.id,
          filter: `${quoteIdentifier(column.table_alias || column.table_name)}.${quoteIdentifier(column.column_name)} ${filter.filter}`,
        });
      }
    });
  });

  const finalFilter = [];

  for (let i = 0; i < filterLength + 1; i += 1) {
    const filterRow: string[] = [];
    filterList.forEach((filterCell) => {
      if (filterCell.id === i) {
        filterRow.push(filterCell.filter);
      }
    });
    if (filterRow.length > 0) {
      finalFilter.push(`(${filterRow.join(' AND ')})`);
    }
  }
  whereQuery += finalFilter.join(' OR ');

  if (whereQuery.length > 0) {
    return `(${whereQuery})`;
  }

  return whereQuery;
};

/**
 * Extracts tables used in USING clauses
 * @param data The query configuration object
 * @returns Array of table references for USING clause
 */
const getUsingTables = (data: QueryType) => {
  const usings = _.cloneDeep(data.using);

  const usingTables: string[] = [];

  usings.forEach((using) => {
    const table = using.main_table;
    usingTables.push(formatTableReference(table) +
      (table.table_alias ? ' AS ' + quoteIdentifier(table.table_alias) : ''));
  });

  return usingTables;
};

/**
 * Builds conditions for USING clauses
 * @param data The query configuration object
 * @returns Array of condition strings for USING clause
 */
const getUsingConditions = (data: QueryType) => {
  const usings = _.cloneDeep(data.using);

  const usingConditions: string[] = [];

  usings.forEach((using) => {
    using.conditions.forEach((condition) => {
      usingConditions.push(
        `${quoteIdentifier(condition.secondary_table.table_alias || condition.secondary_table.table_name)}.${quoteIdentifier(condition.secondary_column)} = ${quoteIdentifier(using.main_table.table_alias || using.main_table.table_name)}.${quoteIdentifier(condition.main_column)}`,
      );
    });
  });

  return usingConditions;
};

/**
 * Processes RETURNING clause for DML operations
 * @param data The query configuration object
 * @returns The RETURNING clause SQL string
 */
const addReturningToQuery = (data: QueryType) => {
  const columns = _.cloneDeep(data.columns);

  let returning = '';
  const returningColumns: string[] = [];

  columns.forEach((column) => {
    if (column.returning || column.returningOnly) {
      // Always quote the alias if present, otherwise table/col
      if (column.column_alias && column.column_alias.length > 0) {
        returningColumns.push(quoteIdentifier(column.column_alias));
      } else {
        returningColumns.push(`${quoteIdentifier(column.table_alias || column.table_name)}.${quoteIdentifier(column.column_name)}`);
      }
    }
  });

  returning += returningColumns.join(', ');

  if (data.returning) {
    return '*';
  }
  return returning;
};

/**
 * Processes values for INSERT operations
 * Handles multiple rows and NULL values
 * @param data The query configuration object
 * @param query The squel insert query object
 * @returns Array of value lists for insertion
 */
const addInsertValuesToQuery = (data: QueryType, query: squel.PostgresInsert) => {
  const columns = _.cloneDeep(data.columns);
  const valuesList = [];

  for (let i = 0; i < data.rows; i += 1) {
    columns.forEach((column) => {
      if (!column.returningOnly) {
        const { value, importedSql } = column.column_values[i];
        if (importedSql !== undefined) {
          query.set(column.column_name, importedSql, { dontQuote: true });
        } else if (value === '') {
          query.set(column.column_name, 'NULL', { dontQuote: true });
        } else if (/^(DEFAULT|NULL)$/i.test(value)) {
          query.set(column.column_name, value.toUpperCase(), { dontQuote: true });
        } else {
          query.set(column.column_name, value);
        }
      }
    });

    valuesList.push(query.toString().split('\n').slice(-1).toString().split('VALUES').slice(-1));
  }
  return valuesList;
};

/**
 * Processes column values for UPDATE operations
 * @param data The query configuration object
 * @param query The squel update query object
 */
const addUpdateValuesToQuery = (data: QueryType, query: squel.PostgresUpdate) => {
  const columns = _.cloneDeep(data.columns);

  columns.forEach((column) => {
    if (!column.returningOnly && column.table_id === data.tables[0].id && column.value_enabled) {
      query.set(column.column_name, column.column_value, { dontQuote: true });
    }
  });
};

/**
 * Builds a complete DELETE query with USING and WHERE clauses
 * @param data The query configuration object
 * @returns The complete DELETE query SQL string
 */
export const buildDeleteQuery = (data: QueryType) => {
  const query = squelPostgres.delete({
    useAsForTableAliasNames: true,
    fieldAliasQuoteCharacter: '',
    tableAliasQuoteCharacter: '',
    nameQuoteCharacter: '"',
    separator: '\n',
  });

  query.from(formatTableReference(data.tables[0]));

  const usingTables = getUsingTables(data);
  const usingConditions = getUsingConditions(data);

  return `${`${
    query.toString() +
    (usingTables.length > 0
      ? `\nUSING ${usingTables.join(', ')}\n` +
        'WHERE ' +
        `(${usingConditions.join(' AND ')})` +
        (addFilterToQueryNew(data).length > 0 ? ` AND ${addFilterToQueryNew(data)}` : '')
      : addFilterToQueryNew(data).length > 0
        ? `\nWHERE ${addFilterToQueryNew(data)}`
        : '')
  }\n${addReturningToQuery(data).length > 0 ? `RETURNING ${addReturningToQuery(data)}` : ''}`};`;
};

/**
 * Builds a complete INSERT query with VALUES and RETURNING clauses
 * @param data The query configuration object
 * @returns The complete INSERT query SQL string
 */
export const buildInsertQuery = (data: QueryType) => {
  try {
    // Check if there are any tables
    if (!data.tables || data.tables.length === 0) {
      return '';
    }

    const query = squelPostgres.insert({
      useAsForTableAliasNames: true,
      fieldAliasQuoteCharacter: '',
      tableAliasQuoteCharacter: '',
      nameQuoteCharacter: '"',
      separator: '\n',
    });

    query.into(formatTableReference(data.tables[0]));

    const columnString: string[] = [];
    data.columns.forEach((column) => {
      if (!column.returningOnly) {
        columnString.push(quoteIdentifier(column.column_name));
      }
    });

    if (data.fromQuery) {
      const columnsPart = columnString.length > 0 ? `(${columnString.join(', ')})` : '';
      const subqueryPart = data.subquerySql.slice(0, -1);
      const returningPart = addReturningToQuery(data).length > 0 ? `RETURNING ${addReturningToQuery(data)}` : '';

      return `${query.toString()} ${columnsPart}\n${subqueryPart}\n${returningPart};`;
    }

    const lastQueryLine = query.toString().split('\n').slice(-1).join('\n');
    const columnsPart =
      columnString.length > 0
        ? `(${columnString.join(', ')})\nVALUES ${addInsertValuesToQuery(data, query).join(',')}\n`
        : '';
    const returningPart = addReturningToQuery(data).length > 0 ? `RETURNING ${addReturningToQuery(data)}` : '';

    return `INSERT\n${lastQueryLine} ${columnsPart}${returningPart};`;
  } catch (error) {
    // Return an empty string or a default query instead of throwing
    console.error('Error building INSERT query:', error);
    return '';
  }
};

/**
 * Builds a complete UPDATE query with SET, FROM, WHERE, and RETURNING clauses
 * @param data The query configuration object
 * @returns The complete UPDATE query SQL string
 */
export const buildUpdateQuery = (data: QueryType) => {
  const query = squelPostgres.update({
    useAsForTableAliasNames: true,
    fieldAliasQuoteCharacter: '',
    tableAliasQuoteCharacter: '',
    nameQuoteCharacter: '"',
    separator: '\n',
  });

  const target = data.tables[0];
  query.table(formatTableReference(target) + (target.table_alias ? ' AS ' + quoteIdentifier(target.table_alias) : ''));

  addUpdateValuesToQuery(data, query);

  const sources = getUsingTables(data);
  const filters = getUsingConditions(data);
  const targetFilters = addFilterToQueryNew(data);
  if (targetFilters) filters.push(targetFilters);
  const returning = addReturningToQuery(data);
  return query.toString() +
    (sources.length ? '\nFROM ' + sources.join(', ') : '') +
    (filters.length ? '\nWHERE ' + filters.join(' AND ') : '') +
    (returning ? '\nRETURNING ' + returning : '') + ';';
};
