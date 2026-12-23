import { QueryType } from '../types/queryTypes';
import { parseCanvasSql } from './canvasSqlParser';

export const hasIncompleteVisualWindowFrame = (query: QueryType): boolean => {
  const visited = new Set<QueryType>();
  const visit = (current: QueryType): boolean => {
    if (visited.has(current)) return false;
    visited.add(current);
    if ((current.columns || []).some((column) => column.is_window_function && column.window_frame_invalid)) return true;
    if ((current.ctes || []).some((cte) => visit(cte.query))) return true;
    if ((current.tables || []).some((table) => table.derivedQuery && visit(table.derivedQuery))) return true;
    return (current.sets || []).some((set) => set.query && visit(set.query));
  };
  return visit(query);
};

export const hasWindowFrame = (query: QueryType): boolean => {
  const visited = new Set<QueryType>();
  const visit = (current: QueryType): boolean => {
    if (visited.has(current)) return false;
    visited.add(current);
    if ((current.columns || []).some((column) => column.is_window_function && column.window_frame)) return true;
    if ((current.ctes || []).some((cte) => visit(cte.query))) return true;
    if ((current.tables || []).some((table) => table.derivedQuery && visit(table.derivedQuery))) return true;
    return (current.sets || []).some((set) => set.query && visit(set.query));
  };
  return visit(query);
};

export const isValidAdvancedWindowFrame = (frame: string): boolean => {
  if (!frame.trim()) return true;
  try {
    parseCanvasSql(`SELECT SUM(0) OVER (ORDER BY 1 ${frame})`);
    return true;
  } catch {
    return false;
  }
};

export const parseStructuredRowsFrame = (value: string): { start: string; offset: string } | null => {
  const match = /^ROWS BETWEEN (UNBOUNDED PRECEDING|([1-9]\d*) PRECEDING) AND CURRENT ROW$/i.exec(value.trim());
  return match ? { start: match[1].toUpperCase(), offset: match[2] || '' } : null;
};

export const formatStructuredRowsFrame = (start: string, offset: string): string => {
  const bound = start === 'UNBOUNDED PRECEDING'
    ? start
    : /^([1-9]\d*) PRECEDING$/i.test(start)
      ? start
      : /^\d+$/.test(offset) && Number(offset) > 0
        ? `${offset} PRECEDING`
        : '';
  return bound ? `ROWS BETWEEN ${bound} AND CURRENT ROW` : '';
};
