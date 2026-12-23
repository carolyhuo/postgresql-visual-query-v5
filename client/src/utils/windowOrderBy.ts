import { splitSqlList, sqlTokens, topLevelSqlTokens } from './sqlTokens';

export type WindowOrderKey = {
  expression: string;
  direction: 'ASC' | 'DESC';
  nulls: '' | 'FIRST' | 'LAST';
};

export const parseWindowOrderBy = (value: string): WindowOrderKey[] | null => {
  if (!value.trim()) return [];
  try {
    const keys = splitSqlList(value).map((item) => {
      let expression = item;
      const topLevelTokens = topLevelSqlTokens(sqlTokens(expression));
      if (topLevelTokens.some(({ text }) => /^[a-z_][\w$]*$/i.test(text) && text.toUpperCase() === 'USING')) {
        return null;
      }
      let nulls: WindowOrderKey['nulls'] = '';
      let direction: WindowOrderKey['direction'] = 'ASC';
      const nullsMatch = /\s+NULLS\s+(FIRST|LAST)\s*$/i.exec(expression);
      if (nullsMatch) {
        nulls = nullsMatch[1].toUpperCase() as WindowOrderKey['nulls'];
        expression = expression.slice(0, nullsMatch.index).trim();
      } else if (/\s+NULLS\b/i.test(expression)) {
        return null;
      }
      const directionMatch = /\s+(ASC|DESC)\s*$/i.exec(expression);
      if (directionMatch) {
        direction = directionMatch[1].toUpperCase() as WindowOrderKey['direction'];
        expression = expression.slice(0, directionMatch.index).trim();
      }
      return expression ? { expression, direction, nulls } : null;
    });
    return keys.length && keys.every(Boolean) ? keys as WindowOrderKey[] : null;
  } catch {
    return null;
  }
};

export const formatWindowOrderBy = (keys: WindowOrderKey[]): string => keys
  .filter((key) => key.expression.trim())
  .map(({ expression, direction, nulls }) =>
    `${expression.trim()} ${direction}${nulls ? ` NULLS ${nulls}` : ''}`,
  )
  .join(', ');
