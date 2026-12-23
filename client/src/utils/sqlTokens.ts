// Retain source offsets so normalization can preserve literals and comments.
export type SqlToken = { text: string; upper: string; start: number; end: number };

export const sqlTokens = (sql: string): SqlToken[] => {
  const pattern = /--[^\n]*|\/\*|\$([a-z_]\w*)?\$[\s\S]*?\$\1\$|[eE]'(?:''|\\.|[^'\\])*'|'(?:''|[^'])*'|"(?:[^"]|"")*"|[a-z_][\w$]*|\d+|[^\s]/gi;
  const tokens: SqlToken[] = [];
  for (let match = pattern.exec(sql); match; match = pattern.exec(sql)) {
    const text = match[0];
    if (text.startsWith('--')) continue;
    if (text === "'" || text === '"') throw new Error('Unclosed SQL quoted token.');
    if (text === '$' && /^\$[a-z_0-9]*\$/i.test(sql.slice(match.index))) {
      throw new Error('Unclosed SQL dollar-quoted string.');
    }
    if (text === '/*') {
      let depth = 1;
      const comment = /\/\*|\*\//g;
      comment.lastIndex = pattern.lastIndex;
      for (let delimiter = comment.exec(sql); delimiter; delimiter = comment.exec(sql)) {
        depth += delimiter[0] === '/*' ? 1 : -1;
        if (depth === 0) break;
      }
      pattern.lastIndex = depth === 0 ? comment.lastIndex : sql.length;
      if (depth !== 0) throw new Error('Unclosed SQL block comment.');
      continue;
    }
    tokens.push({ text, upper: text.toUpperCase(), start: match.index, end: pattern.lastIndex });
  }
  return tokens;
};

export const topLevelSqlTokens = (tokens: SqlToken[]): SqlToken[] => {
  let depth = 0;
  return tokens.filter(({ text }) => {
    if (text === ')' || text === ']') depth -= 1;
    const top = depth === 0;
    if (text === '(' || text === '[') depth += 1;
    return top;
  });
};

export const splitSqlList = (sql: string): string[] => {
  let start = 0;
  return [
    ...topLevelSqlTokens(sqlTokens(sql)).filter(({ text }) => text === ',').map(({ start: at, end }) => {
      const item = sql.slice(start, at);
      start = end;
      return item;
    }),
    sql.slice(start),
  ].map((item) => item.trim()).filter(Boolean);
};

export const splitSqlStatements = (sql: string): string[] => {
  const tokens = sqlTokens(sql);
  const statements: string[] = [];
  let start = 0;
  topLevelSqlTokens(tokens).filter((token) => token.text === ';').forEach((token) => {
    const statement = sql.slice(start, token.end).trim();
    if (sqlTokens(statement).some((item) => item.text !== ';')) statements.push(statement);
    start = token.end;
  });
  const last = sql.slice(start).trim();
  if (sqlTokens(last).length) statements.push(last);
  return statements;
};
