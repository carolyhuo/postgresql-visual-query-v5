import { QueryType } from '../types/queryTypes';

export const ADD_QUERY = 'ADD_QUERY';
export const UPDATE_QUERIES = 'UPDATE_QUERIES';
export const REMOVE_MAIN_FROM_QUERIES = 'REMOVE_MAIN_FROM_QUERIES';
export const DELETE_QUERIES = 'DELETE_QUERIES';
export const COPY_QUERY = 'COPY_QUERY';

export const addQuery = (activeQueryId: number) => ({ type: ADD_QUERY, payload: { activeQueryId } });

export const copyQuery = (sourceQuery: QueryType) => ({
  type: COPY_QUERY,
  payload: { sourceQuery },
});

export const updateQueries = (lastQuery: QueryType, activeQueryId: number) => ({
  type: UPDATE_QUERIES,
  payload: { lastQuery, activeQueryId },
});

export const deleteQueries = () => ({ type: DELETE_QUERIES });

export const removeMainFromQueries = () => ({ type: REMOVE_MAIN_FROM_QUERIES });

export const IMPORT_QUERY_WORKSPACES = 'IMPORT_QUERY_WORKSPACES';
export const importQueryWorkspaces = (previous: QueryType, first: QueryType, rest: QueryType[]) => ({
  type: IMPORT_QUERY_WORKSPACES,
  payload: { previous, first, rest },
} as const);
export type ImportQueryWorkspacesAction = ReturnType<typeof importQueryWorkspaces>;

export const RESTORE_QUERY_WORKSPACE = 'RESTORE_QUERY_WORKSPACE';
export const restoreQueryWorkspace = (active: QueryType, inactive: QueryType[]) => ({
  type: RESTORE_QUERY_WORKSPACE,
  payload: { active, inactive },
} as const);
export type RestoreQueryWorkspaceAction = ReturnType<typeof restoreQueryWorkspace>;
