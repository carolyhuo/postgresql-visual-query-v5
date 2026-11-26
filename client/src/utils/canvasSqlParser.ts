import { AST, Parser } from 'node-sql-parser';
import { CTEType } from '../types/queryTypes';
import { normalizeSqlForCanvas } from './sqlToCanvas';
import { SqlToken, splitSqlList, sqlTokens, topLevelSqlTokens } from './sqlTokens';

type Node = Record<string, any>;
type Edit = { start: number; end: number; text: string };

const parser = new Parser();
const postgres = { database: 'Postgresql' };
const parse = (sql: string) => parser.astify(normalizeSqlForCanvas(sql), postgres);
const firstSelect = (sql: string): Node => {
  const ast = parse(sql);
  const select = Array.isArray(ast) ? ast[0] : ast;
  if (select?.type !== 'select') throw new Error('Expected a SELECT expression.');
  return select;
};
const functionName = (node: Node) => typeof node.name === 'string' ? node.name : node.name?.name?.[0]?.value;

const applyEdits = (sql: string, changes: Edit[]) => {
  let last = sql.length;
  return changes.slice().sort((a, b) => b.start - a.start).reduce((text, edit) => {
    if (edit.end > last) throw new Error('Overlapping clauses cannot be mapped to the canvas.');
    last = edit.start;
    return text.slice(0, edit.start) + edit.text + text.slice(edit.end);
  }, sql);
};

const visit = (value: unknown, rewrite: (node: Node) => Node): unknown => {
  if (Array.isArray(value)) return value.map((item) => visit(item, rewrite));
  if (!value || typeof value !== 'object') return value;
  const record = value as Node;
  Object.keys(record).forEach((key) => {
    record[key] = visit(record[key], rewrite);
  });
  return rewrite(record);
};

const parens = (tokens: SqlToken[]) => {
  const pairs = new Map<number, number>();
  const parents: (number | undefined)[] = [];
  const stack: number[] = [];
  tokens.forEach(({ text }, i) => {
    parents[i] = stack[stack.length - 1];
    if (text === '(') stack.push(i);
    if (text === ')') {
      const open = stack.pop();
      if (open !== undefined) {
        pairs.set(open, i);
        pairs.set(i, open);
      }
    }
  });
  return { pairs, parents };
};

const identifier = (token?: SqlToken) => token && /^[a-z_][\w$]*$/i.test(token.text) ? token.text.toLowerCase() : '';
const relationIdentifier = (token?: SqlToken) => Boolean(identifier(token) || token?.text.startsWith('"'));

const frameOrThrow = (frame: string) => {
  const bound = '(?:UNBOUNDED (?:PRECEDING|FOLLOWING)|CURRENT ROW|[0-9]+ (?:PRECEDING|FOLLOWING))';
  const pattern = new RegExp(`^(?:ROWS|RANGE|GROUPS) (?:BETWEEN ${bound} AND ${bound}|${bound})(?: EXCLUDE (?:CURRENT ROW|GROUP|TIES|NO OTHERS))?$`, 'i');
  const text = frame.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!pattern.test(text)) throw new Error('This window frame cannot be represented on the canvas.');
  return text;
};

const parseExtendedWindows = (sql: string): AST | AST[] => {
  const tokens = sqlTokens(sql);
  const { pairs, parents } = parens(tokens);
  const scopeOf = (at: number) => {
    let parent = parents[at];
    while (parent !== undefined) {
      for (let i = at - 1; i > parent; i--) {
        if (tokens[i].upper === 'SELECT' && parents[i] === parent) return i;
      }
      parent = parents[parent];
    }
    for (let i = at - 1; i >= 0; i--) {
      if (tokens[i].upper === 'SELECT' && parents[i] === undefined) return i;
    }
    return -1;
  };
  const changes: Edit[] = [];
  const scopes = new Map<number, Map<string, string>>();
  tokens.forEach((token, index) => {
    if (token.upper !== 'WINDOW' || !identifier(tokens[index + 1]) ||
        tokens[index + 2]?.upper !== 'AS' || tokens[index + 3]?.text !== '(') return;

    const scope = scopeOf(index);
    const definitions = new Map<string, string>();
    let current = index + 1;
    let last = current;
    while (identifier(tokens[current]) && tokens[current + 1]?.upper === 'AS' && tokens[current + 2]?.text === '(') {
      const close = pairs.get(current + 2);
      if (close === undefined) throw new Error('Unclosed named window.');
      const name = identifier(tokens[current]);
      if (definitions.has(name)) throw new Error(`Duplicate window definition "${name}".`);
      definitions.set(name, sql.slice(tokens[current + 2].end, tokens[close].start));
      last = close;
      current = close + 2;
      if (tokens[close + 1]?.text !== ',') break;
    }
    scopes.set(scope, definitions);
    changes.push({ start: token.start, end: tokens[last].end, text: '' });
  });

  const readSpecification = (body: string, definitions: Map<string, string>, seen = new Set<string>()): Node => {
    const clauses = topLevelSqlTokens(sqlTokens(body));
    const head = clauses[0];
    const inherited = head && !['PARTITION', 'ORDER', 'ROWS', 'RANGE', 'GROUPS'].includes(head.upper)
      ? identifier(head) : '';
    let parent: Node = {};
    if (inherited) {
      const definition = definitions.get(inherited);
      if (definition === undefined || seen.has(inherited)) throw new Error(`Unknown or cyclic window "${inherited}".`);
      parent = readSpecification(definition, definitions, new Set(Array.from(seen).concat(inherited)));
      body = body.slice(head.end);
    }
    const items = topLevelSqlTokens(sqlTokens(body));
    const frame = items.find((token) => ['ROWS', 'RANGE', 'GROUPS'].includes(token.upper));
    const frameText = frame ? frameOrThrow(body.slice(frame.start)) : '';
    const core = frame ? body.slice(0, frame.start) : body;
    const orderIndex = items.findIndex((token, i) => token.upper === 'ORDER' && items[i + 1]?.upper === 'BY');
    const hasOrder = orderIndex >= 0;
    const orderStart = hasOrder ? items[orderIndex + 1].end : core.length;
    const using = new Map<number, string>();
    const keys = hasOrder ? splitSqlList(core.slice(orderStart)).map((key, index) => {
      const match = /^(.*)\s+USING\s+([<>])(?:\s+(NULLS\s+(?:FIRST|LAST)))?$/i.exec(key);
      if (!match) return key;
      using.set(index, match[2]);
      return `${match[1]} ${match[2] === '>' ? 'DESC' : 'ASC'}${match[3] ? ` ${match[3]}` : ''}`;
    }) : [];
    const syntax = core.slice(0, orderStart) + (hasOrder ? ` ${keys.join(', ')}` : '');
    const expression = firstSelect(`SELECT SUM(0) OVER (${syntax})`).columns[0].expr;
    const local = expression.over.as_window_specification.window_specification;
    using.forEach((operator, position) => { local.orderby[position].canvasUsing = operator; });
    if (inherited && (local.partitionby || (parent.orderby && local.orderby) || parent.canvasFrame)) {
      throw new Error('This named window overrides an inherited clause.');
    }
    return {
      ...local,
      partitionby: local.partitionby || parent.partitionby,
      orderby: local.orderby || parent.orderby,
      canvasFrame: frameText,
    };
  };

  let prefix = 'canvas_window_';
  while (sql.toLowerCase().includes(prefix)) prefix = `_${prefix}`;
  const substitutions = new Map<string, Node>();
  tokens.forEach((token, index) => {
    if (token.upper !== 'OVER' || tokens[index - 1]?.text !== ')') return;
    let argsEnd = index - 1;
    let argsStart = pairs.get(argsEnd);
    let filter: Node | undefined;
    if (argsStart !== undefined && tokens[argsStart - 1]?.upper === 'FILTER') {
      if (tokens[argsStart + 1]?.upper !== 'WHERE') return;
      const filterText = sql.slice(tokens[argsStart + 1].end, tokens[argsEnd].start);
      filter = { where: firstSelect(`SELECT 1 WHERE ${filterText}`).where };
      argsEnd = argsStart - 2;
      argsStart = pairs.get(argsEnd);
    }
    if (argsStart === undefined || tokens[argsEnd]?.text !== ')') return;
    const fn = identifier(tokens[argsStart - 1]);
    if (!fn || tokens[argsStart - 2]?.text === '.') return;
    const definitions = scopes.get(scopeOf(index)) || new Map<string, string>();
    const opened = tokens[index + 1];
    const close = opened?.text === '(' ? pairs.get(index + 1) : index + 1;
    if (!opened || close === undefined || (opened.text !== '(' && !identifier(opened))) return;
    const body = opened.text === '(' ? sql.slice(opened.end, tokens[close].start) : opened.text;
    const argumentsSql = sql.slice(tokens[argsStart].end, tokens[argsEnd].start);
    const args = firstSelect(`SELECT canvas_arguments(${argumentsSql})`).columns[0].expr.args;
    const specification = readSpecification(body, definitions);
    const key = `${prefix}${substitutions.size}`;
    substitutions.set(key, {
      type: 'window_func', name: fn.toUpperCase(), args, filter,
      over: { as_window_specification: { window_specification: specification } },
    });
    changes.push({ start: tokens[argsStart - 1].start, end: tokens[close].end, text: `${key}()` });
  });
  if (!substitutions.size) throw new Error('No additional window expressions could be parsed.');
  const result = parse(applyEdits(sql, changes));
  return visit(result, (node) => substitutions.get(functionName(node)) || node) as AST | AST[];
};

const readPostgres = (sql: string): AST | AST[] => {
  try {
    return parse(sql);
  } catch (error) {
    try {
      return parseExtendedWindows(sql);
    } catch {
      const tokens = sqlTokens(sql);
      const { pairs } = parens(tokens);
      const close = tokens[0]?.text === '(' ? pairs.get(0) : undefined;
      if (close !== undefined && tokens[1]?.upper === 'SELECT' &&
          ['UNION', 'INTERSECT', 'EXCEPT'].includes(tokens[close + 1]?.upper)) {
        let alias = 'canvas_set_operand';
        while (sql.toLowerCase().includes(alias)) alias = '_' + alias;
        const prefix = 'SELECT * FROM ' + sql.slice(0, tokens[close].end) + ' AS ' + alias;
        const equivalent = prefix + ' ' + sql.slice(tokens[close + 1].start);
        try {
          return parse(equivalent);
        } catch {
          throw error;
        }
      }
      throw error;
    }
  }
};

const cteIdentifier = (token?: SqlToken) => {
  if (token?.text.startsWith('"')) return token.text.slice(1, -1).replace(/""/g, '"');
  return identifier(token);
};

const readRecursiveClauses = (tokens: SqlToken[], start: number) => {
  let at = start;
  const readName = () => {
    const name = cteIdentifier(tokens[at]);
    if (!name) throw new Error('Expected a column name in the recursive CTE clause.');
    at += 1;
    return name;
  };
  const expect = (keyword: string) => {
    if (tokens[at]?.upper !== keyword) throw new Error('Expected ' + keyword + ' in the recursive CTE clause.');
    at += 1;
  };
  const names = () => {
    const columns = [readName()];
    while (tokens[at]?.text === ',') {
      at += 1;
      columns.push(readName());
    }
    return columns;
  };
  const markValue = () => {
    const token = tokens[at];
    if (!token || !/^(?:'|[eE]'|[0-9]+$|TRUE$|FALSE$)/i.test(token.text)) {
      throw new Error('CYCLE mark and default must be simple SQL literals for canvas import.');
    }
    at += 1;
    return token.text;
  };
  let search: CTEType['search'];
  let cycle: CTEType['cycle'];
  if (tokens[at]?.upper === 'SEARCH') {
    at += 1;
    const order = tokens[at]?.upper;
    if (order !== 'DEPTH' && order !== 'BREADTH') throw new Error('SEARCH requires DEPTH or BREADTH FIRST.');
    at += 1;
    expect('FIRST');
    expect('BY');
    const columns = names();
    expect('SET');
    search = { order, columns, output: readName() };
  }
  if (tokens[at]?.upper === 'CYCLE') {
    at += 1;
    const columns = names();
    expect('SET');
    const mark = readName();
    let markValues: NonNullable<CTEType['cycle']>['markValues'];
    if (tokens[at]?.upper === 'TO') {
      at += 1;
      const cycleValue = markValue();
      expect('DEFAULT');
      markValues = { cycle: cycleValue, normal: markValue() };
    }
    expect('USING');
    cycle = { columns, mark, path: readName(), markValues };
  }
  return { search, cycle, end: at };
};

export const parseCanvasSql = (sql: string): AST | AST[] => {
  const tokens = sqlTokens(sql);
  const { pairs } = parens(tokens);
  const changes: Edit[] = [];
  const literals = new Map<string, string>();
  const comparisons = new Map<string, { operator: string; value: Node }>();
  const cteHeaders = new Map<string, {
    name: string; materialization?: string; search?: CTEType['search']; cycle?: CTEType['cycle'];
  }>();
  const limits = new Map<number, number>();
  const naturalJoins = new Set<string>();
  let prefix = 'canvas_import_';
  while (sql.toLowerCase().includes(prefix)) prefix = `_${prefix}`;
  const marker = () => `${prefix}${changes.length}`;
  const rawExpression = (start: number, end: number) => {
    const key = marker();
    literals.set(key, sql.slice(tokens[start].start, tokens[end].end));
    changes.push({ start: tokens[start].start, end: tokens[end].end, text: `${key}()` });
  };
  tokens.forEach((token, i) => {
    if (token.upper === 'FETCH' && ['FIRST', 'NEXT'].includes(tokens[i + 1]?.upper) &&
        /^\d+$/.test(tokens[i + 2]?.text || '') && /^ROWS?$/.test(tokens[i + 3]?.upper || '')) {
      const ties = tokens[i + 4]?.upper === 'WITH' && tokens[i + 5]?.upper === 'TIES';
      if (!ties && tokens[i + 4]?.upper !== 'ONLY') return;
      const offsetEnd = /^ROWS?$/.test(tokens[i - 1]?.upper || '') ? i - 2 : i - 1;
      const hasOffset = tokens[offsetEnd - 1]?.upper === 'OFFSET' && /^\d+$/.test(tokens[offsetEnd]?.text || '');
      let value = Number(tokens[i + 2].text);
      if (ties) {
        let unique = -1000000 - limits.size;
        while (sql.includes(String(unique)) || limits.has(unique)) unique -= 1;
        limits.set(unique, value);
        value = unique;
      }
      changes.push({
        start: hasOffset ? tokens[offsetEnd - 1].start : token.start,
        end: tokens[i + (ties ? 5 : 4)].end,
        text: `LIMIT ${value}${hasOffset ? ` OFFSET ${tokens[offsetEnd].text}` : ''}`,
      });
    }
    if (token.upper === 'NATURAL') {
      let join = i + 1;
      if (['INNER', 'LEFT', 'RIGHT', 'FULL'].includes(tokens[join]?.upper)) join += 1;
      if (tokens[join]?.upper === 'OUTER') join += 1;
      if (tokens[join]?.upper !== 'JOIN' || !relationIdentifier(tokens[join + 1])) return;
      let end = join + 1;
      if (tokens[end + 1]?.text === '.' && relationIdentifier(tokens[end + 2])) end += 2;
      const boundary = ['CROSS', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'NATURAL', 'JOIN', 'WHERE', 'GROUP',
        'HAVING', 'WINDOW', 'ORDER', 'LIMIT', 'FETCH', 'OFFSET', 'UNION', 'INTERSECT', 'EXCEPT'];
      if (tokens[end + 1]?.upper === 'AS' && relationIdentifier(tokens[end + 2])) end += 2;
      else if (relationIdentifier(tokens[end + 1]) && !boundary.includes(tokens[end + 1]?.upper)) end += 1;
      if (tokens[end + 1]?.text === '(') end = pairs.get(end + 1) ?? end;
      const key = marker();
      naturalJoins.add(key);
      changes.push({ start: token.start, end: token.end, text: '' });
      changes.push({ start: tokens[end].end, end: tokens[end].end, text: ' USING (' + key + ')' });
    }
    if (token.upper === 'IS') {
      const negated = tokens[i + 1]?.upper === 'NOT';
      const next = i + (negated ? 2 : 1);
      if (tokens[next]?.upper === 'DISTINCT' && tokens[next + 1]?.upper === 'FROM' &&
          /^(?:'|NULL$|TRUE$|FALSE$)/i.test(tokens[next + 2]?.text || '')) {
        const key = marker();
        const value = firstSelect(`SELECT ${tokens[next + 2].text}`).columns[0].expr;
        comparisons.set(key, { operator: negated ? 'IS NOT DISTINCT FROM' : 'IS DISTINCT FROM', value });
        changes.push({ start: token.start, end: tokens[next + 2].end, text: `= ${key}()` });
      }
    }
    if (token.upper === 'AS') {
      const negated = tokens[i + 1]?.upper === 'NOT';
      const modifierEnd = i + (negated ? 2 : 1);
      const materialized = tokens[modifierEnd]?.upper === 'MATERIALIZED';
      const body = materialized ? modifierEnd + 1 : i + 1;
      const close = tokens[body]?.text === '(' ? pairs.get(body) : undefined;
      const clauses = close !== undefined && ['SEARCH', 'CYCLE'].includes(tokens[close + 1]?.upper)
        ? readRecursiveClauses(tokens, close + 1) : undefined;
      if (close !== undefined && (materialized || clauses)) {
        const header = tokens[i - 1]?.text === ')' ? (pairs.get(i - 1) ?? 0) - 1 : i - 1;
        const name = cteIdentifier(tokens[header]);
        if (!name) return;
        const key = marker();
        cteHeaders.set(key, {
          name, materialization: materialized ? (negated ? 'NOT MATERIALIZED' : 'MATERIALIZED') : undefined,
          search: clauses?.search, cycle: clauses?.cycle,
        });
        changes.push({ start: tokens[header].start, end: tokens[header].end, text: key });
        if (materialized) changes.push({ start: tokens[i + 1].start, end: tokens[modifierEnd].end, text: '' });
        if (clauses) changes.push({ start: tokens[close + 1].start, end: tokens[clauses.end - 1].end, text: '' });
      }
    }
    if (token.upper === 'GROUPING' && tokens[i + 1]?.upper === 'SETS' && tokens[i + 2]?.text === '(') {
      const close = pairs.get(i + 2);
      if (close !== undefined) rawExpression(i, close);
    }
    if (token.upper === 'ARRAY' && tokens[i + 1]?.text === '[') {
      let depth = 0;
      const closing = tokens.findIndex((part, index) => {
        if (index <= i) return false;
        if (part.text === '[') depth += 1;
        if (part.text === ']') depth -= 1;
        return part.text === ']' && depth === 0;
      });
      if (closing < 0) return;
      let end = closing;
      if (tokens[end + 1]?.text === ':' && tokens[end + 2]?.text === ':' && identifier(tokens[end + 3])) {
        end += 3;
        while (tokens[end + 1]?.text === '[' && tokens[end + 2]?.text === ']') end += 2;
      }
      rawExpression(i, end);
    }
    if (token.upper === 'VALUES' && tokens[i - 1]?.text === '(' && tokens[i - 2]?.upper === 'AS') {
      const elements: string[] = [];
      let cursor = i + 1;
      while (tokens[cursor]?.text === '(') {
        const close = pairs.get(cursor);
        if (close !== cursor + 2 || !/^\d+$/.test(tokens[cursor + 1]?.text || '') ||
            Number(tokens[cursor + 1].text) > 2147483647) break;
        elements.push(tokens[cursor + 1].text);
        cursor = close + 1;
        if (tokens[cursor]?.text !== ',') break;
        cursor += 1;
      }
      if (elements.length && (tokens[cursor]?.text === ')' || tokens[cursor]?.upper === 'UNION')) {
        const select = elements.map((value, index) => `SELECT ${value}${index ? '' : ' AS column1'}`).join(' UNION ALL ');
        changes.push({ start: token.start, end: tokens[cursor].start, text: select + ' ' });
      }
    }
  });
  const ast = readPostgres(applyEdits(sql, changes));
  return visit(ast, (node) => {
    const literal = literals.get(functionName(node));
    if (literal) return { type: 'canvas_sql', sql: literal };
    if (node.type === 'binary_expr' && node.right) {
      const comparison = comparisons.get(functionName(node.right));
      if (comparison) return { ...node, operator: comparison.operator, right: comparison.value };
    }
    const header = node.stmt && cteHeaders.get(node.name?.value);
    if (header) {
      return {
        ...node, name: { ...node.name, value: header.name },
        canvasMaterialization: header.materialization, canvasSearch: header.search, canvasCycle: header.cycle,
      };
    }
    if (Array.isArray(node.using) && node.using.length === 1 && naturalJoins.has(node.using[0]?.value)) {
      return { ...node, using: null, canvasNatural: true };
    }
    if (node.limit?.value?.length && limits.has(node.limit.value[0].value)) {
      node.limit.value[0].value = limits.get(node.limit.value[0].value);
      node.limit.canvasWithTies = true;
    }
    const joinedSet = node.type === 'select' && Array.isArray(node.from) && node.from[node.from.length - 1];
    if (joinedSet?.expr?.parentheses && /^(UNION|INTERSECT|EXCEPT)( ALL)?$/i.test(joinedSet.join || '') &&
        !Reflect.get(node, '_next') && joinedSet.expr.ast?.type === 'select') {
      const from = node.from.slice(0, -1);
      return {
        ...node, from: from.length ? from : null, set_op: joinedSet.join.toLowerCase(),
        _next: { ...joinedSet.expr.ast, parentheses_symbol: true },
      };
    }
    return node;
  }) as AST | AST[];
};
