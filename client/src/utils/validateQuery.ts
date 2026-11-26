import { bannedWords } from './bannedWords';
import { parseCanvasSql } from './canvasSqlParser';
import { splitSqlStatements } from './sqlTokens';

const isReadOnlySelectTree = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.every(isReadOnlySelectTree);
  if (!value || typeof value !== 'object') return true;
  const node = value as Record<string, unknown>;
  if (['update', 'insert', 'delete', 'merge'].includes(String(node.type))) return false;
  if (node.type === 'select' && (node.into as { position?: string } | undefined)?.position) return false;
  return Object.values(node).every(isReadOnlySelectTree);
};

export const validateSql = (sqlString: string, expectedType?: 'select' | 'update') => {
  if (expectedType) {
    try {
      const statements = splitSqlStatements(sqlString);
      if (statements.length !== 1) return false;
      const parsed = parseCanvasSql(statements[0]);
      const ast = Array.isArray(parsed) && parsed.length === 1 ? parsed[0] : parsed;
      return !Array.isArray(ast) && ast.type === expectedType &&
        (expectedType !== 'select' || isReadOnlySelectTree(ast));
    } catch {
      return false;
    }
  }
  const lowerCaseSql = sqlString.toLowerCase().split(' ');
  const invalidKeywords = bannedWords.filter((keyword) => keyword !== 'select' && lowerCaseSql.includes(keyword));

  return !(invalidKeywords.length > 0);
};
