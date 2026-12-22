import axiosClient from '../utils/axiosClient';
import { Dispatch } from 'redux';
import { beginSessionChange, getSessionGeneration, invalidateConnection, setSessionUser } from '../utils/sessionLifecycle';
import { CLOSE_ALL_TABLE_VIEWS } from './tableViewActions';

export const DELETE_QUERY = 'DELETE_QUERY';
export const DELETE_QUERIES = 'DELETE_QUERIES';
export const DELETE_HOST = 'DELETE_HOST';
export const UPDATE_HOST = 'UPDATE_HOST';
export const CONNECT_ERROR = 'CONNECT_ERROR';
export const CONNECTED = 'CONNECTED';
export const LOGGED_IN = 'LOGGED_IN';
export const LOGGED_OUT = 'LOGGED_OUT';
export const CONNECTING = 'CONNECTING';
export const DELETE_DATABASE = 'DELETE_DATABASE';
export const DISCONNECT_FROM_DATABASE = 'DISCONNECT_FROM_DATABASE';
export const PSQL_VERSION = 'PSQL_VERSION';
export const PSQL_RESERVED_KEYWORDS = 'PSQL_RESERVED_KEYWORDS';
export const CONNECT_TO_DATABASE = 'CONNECT_TO_DATABASE';
export const SESSION_EXPIRED = 'SESSION_EXPIRED';

export const errorResponse = (error: unknown) =>
  (error as { response?: { status: number; data?: { code?: string; message?: string; position?: string } } } | null)
    ?.response;

export const errorMessage = (error: unknown) =>
  errorResponse(error)?.data?.message || (error instanceof Error ? error.message : String(error));

export const expireSessionIfNeeded = (error: unknown, generation: number, dispatch: Dispatch) => {
  if (generation !== getSessionGeneration()) return true;
  const response = errorResponse(error);
  if (response?.status === 401 && response.data?.code === 'SESSION_REQUIRED') {
    beginSessionChange();
    setSessionUser('');
    dispatch({ type: SESSION_EXPIRED });
    return true;
  }
  return false;
};

export const clearWorkspace = (dispatch: Dispatch) => {
  dispatch({ type: DELETE_QUERY });
  dispatch({ type: DELETE_DATABASE });
  dispatch({ type: DELETE_QUERIES });
  dispatch({ type: CLOSE_ALL_TABLE_VIEWS });
};

export const disconnect =
  () =>
  (dispatch: Dispatch): void => {
    invalidateConnection();
    dispatch({ type: DELETE_QUERY });
    dispatch({ type: DELETE_DATABASE });
    dispatch({ type: DELETE_QUERIES });
    dispatch({ type: DISCONNECT_FROM_DATABASE });
    dispatch({ type: CLOSE_ALL_TABLE_VIEWS });
  };

export const logout =
  () =>
  async (dispatch: Dispatch): Promise<void> => {
    const generation = beginSessionChange();
    try {
      await axiosClient.post('/database/logout', {});
      if (generation !== getSessionGeneration()) return;
      setSessionUser('');
      clearWorkspace(dispatch);
      dispatch({ type: DELETE_HOST });
      dispatch({ type: LOGGED_OUT });
    } catch (error) {
      if (!expireSessionIfNeeded(error, generation, dispatch)) {
        dispatch({ type: CONNECT_ERROR, payload: errorMessage(error) });
      }
    }
  };

export const getDatabaseVersion =
  () =>
  async (dispatch: Dispatch): Promise<void> => {
    const generation = getSessionGeneration();
    try {
      const response = await axiosClient.post('/database/version', {});
      if (generation === getSessionGeneration() && response.data) {
        dispatch({ type: PSQL_VERSION, payload: response.data.version });
      }
    } catch (error) {
      expireSessionIfNeeded(error, generation, dispatch);
    }
  };

export const getReservedKeywords =
  () =>
  async (dispatch: Dispatch): Promise<void> => {
    const generation = getSessionGeneration();
    try {
      const response = await axiosClient.post('/database/reserved-keywords', {});
      if (generation === getSessionGeneration() && response.data) {
        dispatch({ type: PSQL_RESERVED_KEYWORDS, payload: response.data });
        try {
          sessionStorage.setItem('psql_reserved_keywords', JSON.stringify(response.data));
        } catch {
          // The Redux copy remains available when browser storage is unavailable.
        }
      }
    } catch (error) {
      expireSessionIfNeeded(error, generation, dispatch);
    }
  };

export const connectToDatabase =
  (database: string) =>
  (dispatch: Dispatch): void => {
    dispatch({ type: CONNECT_TO_DATABASE, payload: { database } });
  };
