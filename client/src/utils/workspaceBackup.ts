import isEqual from 'lodash/isEqual';
import type { Node, Viewport } from '@xyflow/react';
import type { RootState } from '../store';
import type { QueryType } from '../types/queryTypes';
import { INITIAL_STATE, queryReducer } from '../reducers/queryReducer';
import { setActiveTab } from '../actions/queryActions';

interface FlowState {
  nodes: Node[];
  viewport: Viewport;
}

export interface WorkspaceBackup {
  format?: 'visual-query-workspace-v1';
  activeQuery: QueryType;
  allQueries: QueryType[];
  databaseInfo: { database: string; user: string };
  flowStates?: Record<string, FlowState>;
  flowState?: FlowState | null;
  allQueryFlowStates?: Record<number, FlowState>;
}

export interface SavedWorkspaceInfo {
  key: string;
  name: string;
  type: string;
  timestamp: string;
  activeQueryId: number;
  hasFlowState: boolean;
  database: string;
}

const format = 'visual-query-workspace-v1';
const flowKey = (id: number) => 'flow-state-' + id;

const flowKeys = (query: QueryType) => [
  flowKey(query.id), flowKey(query.id) + '-main',
  ...(query.ctes || []).flatMap((cte) => [
    flowKey(query.id) + '-' + cte.id,
    flowKey(query.id) + '-' + cte.name,
  ]),
];

const resetRuntime = (key: string, value: unknown) => {
  if (key === 'result' || key === 'error') return null;
  if (key === 'querying') return false;
  if (key === 'queryValid') return true;
  return value;
};

const withoutRuntime = (query: QueryType): QueryType => JSON.parse(JSON.stringify(query, resetRuntime));

const readFlow = (key: string): FlowState | undefined => {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) || 'null');
    return data?.nodes && data?.viewport ? data : undefined;
  } catch {
    return undefined;
  }
};

export const captureWorkspace = ({ query, queries, host }: RootState): WorkspaceBackup => {
  const allQueries = queries.filter((item) => item.id !== query.id);
  const flowStates: Record<string, FlowState> = {};
  [query, ...allQueries].forEach((item) => flowKeys(item).forEach((key) => {
    const flow = readFlow(key);
    if (flow) flowStates[key] = flow;
  }));
  return {
    format,
    activeQuery: withoutRuntime(query),
    allQueries: allQueries.map(withoutRuntime),
    databaseInfo: { database: host.database, user: host.user },
    flowStates,
  };
};

const normalizeQuery = (query: QueryType) => {
  const main = queryReducer(query, setActiveTab('main'));
  return withoutRuntime({
    ...main, activeTab: 'main', mainQueryBackup: null,
    sql: /^SELECT\s*;?$/i.test(main.sql.trim()) ? '' : main.sql,
  });
};

const comparableQueries = (backup: WorkspaceBackup) => [
  backup.activeQuery, ...backup.allQueries,
].map(normalizeQuery).sort((a, b) => a.id - b.id);

export const getSavedWorkspaces = (): SavedWorkspaceInfo[] => JSON.parse(localStorage.getItem('savedQueries') || '[]');

export const getSavedWorkspace = (key: string): WorkspaceBackup | null =>
  JSON.parse(localStorage.getItem('query-' + key) || 'null');

export const hasUnsavedWorkspace = (backup: WorkspaceBackup) => {
  const queries = comparableQueries(backup);
  if (queries.length === 1 && isEqual(queries[0], INITIAL_STATE)) return false;
  try {
    return !getSavedWorkspaces().some((entry) => {
      if (entry.database !== backup.databaseInfo.database) return false;
      try {
        const saved = getSavedWorkspace(entry.key);
        return saved?.databaseInfo.user === backup.databaseInfo.user && isEqual(comparableQueries(saved), queries);
      } catch {
        return false;
      }
    });
  } catch {
    return true;
  }
};

export const defaultWorkspaceName = (database: string) =>
  [database, new Date().toISOString().replace(/[:.]/g, '-')].filter(Boolean).join('-');

export const saveWorkspace = (backup: WorkspaceBackup, name: string, existingKey?: string) => {
  const saved = getSavedWorkspaces();
  const timestamp = new Date().toISOString();
  const base = name + '-' + timestamp.replace(/[:.]/g, '-');
  let key = base;
  let suffix = 2;
  while (localStorage.getItem('query-' + key) !== null) {
    key = base + '-' + suffix;
    suffix += 1;
  }
  const entry: SavedWorkspaceInfo = {
    key, name, timestamp,
    type: backup.activeQuery.queryType,
    database: backup.databaseInfo.database,
    activeQueryId: backup.activeQuery.id,
    hasFlowState: Boolean(Object.keys(backup.flowStates || {}).length),
  };
  localStorage.setItem('query-' + key, JSON.stringify(backup));
  try {
    localStorage.setItem('savedQueries', JSON.stringify([...saved.filter((item) => item.key !== existingKey), entry]));
  } catch (error) {
    localStorage.removeItem('query-' + key);
    throw error;
  }
  if (existingKey) localStorage.removeItem('query-' + existingKey);
};

export const downloadWorkspace = (backup: WorkspaceBackup) => {
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = defaultWorkspaceName(backup.databaseInfo.database).replace(/[\\/:*?"<>|]/g, '_') + '.json';
  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
};

const validQuery = (value: unknown): value is QueryType => {
  if (!value || typeof value !== 'object') return false;
  const query = value as QueryType;
  return Number.isInteger(query.id) && typeof query.queryName === 'string' && typeof query.sql === 'string' &&
    ['SELECT', 'INSERT', 'UPDATE', 'DELETE'].includes(query.queryType) &&
    [query.tables, query.columns, query.joins, query.sets, query.using].every(Array.isArray) &&
    (query.ctes === undefined || Array.isArray(query.ctes));
};

export const readWorkspaceFile = async (file: File): Promise<WorkspaceBackup> => {
  const backup = JSON.parse(await file.text()) as WorkspaceBackup;
  if (backup?.format !== format || typeof backup.databaseInfo?.database !== 'string' ||
      typeof backup.databaseInfo.user !== 'string' || !validQuery(backup.activeQuery) ||
      !Array.isArray(backup.allQueries) || !backup.allQueries.every(validQuery)) {
    throw new Error('Invalid workspace file.');
  }
  const queries = [backup.activeQuery, ...backup.allQueries];
  if (new Set(queries.map((query) => query.id)).size !== queries.length) throw new Error('Duplicate workspace IDs.');
  return {
    ...backup,
    activeQuery: withoutRuntime(backup.activeQuery),
    allQueries: backup.allQueries.map(withoutRuntime),
  };
};

export const restoreWorkspaceFlows = (backup: WorkspaceBackup, current: RootState) => {
  const { activeQuery, allQueries, flowStates, flowState, allQueryFlowStates } = backup;
  const keys = new Set([activeQuery, ...allQueries].flatMap(flowKeys));
  try {
    // Remove layouts for the old workspace before reconnecting restored query IDs with their saved layouts.
    [current.query, ...current.queries].flatMap(flowKeys).concat(Array.from(keys)).forEach((key) =>
      sessionStorage.removeItem(key));
    Object.entries(flowStates || {}).forEach(([key, flow]) => {
      if (keys.has(key) && flow?.nodes && flow.viewport) sessionStorage.setItem(key, JSON.stringify(flow));
    });
    if (!flowStates && flowState) sessionStorage.setItem(flowKey(activeQuery.id), JSON.stringify(flowState));
    if (!flowStates && allQueryFlowStates) {
      Object.entries(allQueryFlowStates).forEach(([id, flow]) => {
        const key = 'flow-state-' + id;
        if (keys.has(key)) sessionStorage.setItem(key, JSON.stringify(flow));
      });
    }
  } catch {
    // The query model can still be restored without the canvas viewport and its saved layout.
  }
};
