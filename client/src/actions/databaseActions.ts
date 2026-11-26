import { Dispatch } from 'redux';
import axiosClient from '../utils/axiosClient';
import { clearWorkspace, errorMessage, errorResponse, expireSessionIfNeeded, LOGGED_IN } from './hostActions';
import { beginSessionChange, getConnectionGeneration, getSessionGeneration, invalidateConnection, setSessionUser } from '../utils/sessionLifecycle';
import type { AppDispatch, RootState } from '../store';

export const ADD_TABLES = 'ADD_TABLES';
export const ADD_COLUMNS = 'ADD_COLUMNS';
export const ADD_CONSTRAINTS = 'ADD_CONSTRAINTS';
export const CHANGE_SELECTED_SCHEMA = 'CHANGE_SELECTED_SCHEMA';
export const UPDATE_SEARCH_EXPR = 'UPDATE_SEARCH_EXPR';
export const DELETE_DATABASE = 'DELETE_DATABASE';
export const UPDATE_HOST = 'UPDATE_HOST';
export const CONNECT_ERROR = 'CONNECT_ERROR';
export const CONNECTED = 'CONNECTED';
export const CONNECTING = 'CONNECTING';
export const ADD_DATABASES = 'ADD_DATABASES';

export const connectToDatabase =
  (database: string) =>
  async (dispatch: Dispatch, getState: () => RootState): Promise<void> => {
    const generation = getSessionGeneration();
    const connection = invalidateConnection();
    dispatch({ type: CONNECTING });
    try {
      const params = { database };
      const [tables, columns, constraints] = await Promise.all([
        axiosClient.post('/database/tables', params),
        axiosClient.post('/database/columns', params),
        axiosClient.post('/database/constraints', params),
      ]);
      if (connection !== getConnectionGeneration()) return;
      dispatch({ type: ADD_TABLES, payload: tables.data.rows });
      dispatch({ type: ADD_COLUMNS, payload: columns.data.rows });
      dispatch({ type: ADD_CONSTRAINTS, payload: constraints.data.rows });
      dispatch({ type: UPDATE_HOST, payload: { database, user: getState().host.user } });
      dispatch({ type: CONNECTED });
    } catch (error) {
      if (connection === getConnectionGeneration() && !expireSessionIfNeeded(error, generation, dispatch)) {
        dispatch({ type: CONNECT_ERROR, payload: errorMessage(error) });
      }
    }
  };

export const changeSelectedSchema = (schema: string) => ({
  type: CHANGE_SELECTED_SCHEMA,
  payload: schema,
});

export const search = (expr: string) => ({
  type: UPDATE_SEARCH_EXPR,
  payload: expr,
});

export const fetchAvailableDatabases =
  () =>
  async (dispatch: Dispatch): Promise<void> => {
    const generation = getSessionGeneration();
    try {
      const response = await axiosClient.post('/database/databases', {});
      if (generation !== getSessionGeneration()) return;
      const availableDatabases = response.data.rows.map((row: { Name: string }) => row.Name);
      dispatch({ type: ADD_DATABASES, payload: availableDatabases });
    } catch (error) {
      if (!expireSessionIfNeeded(error, generation, dispatch)) {
        dispatch({ type: CONNECT_ERROR, payload: errorMessage(error) });
      }
    }
  };

const acceptSession = (user: string, dispatch: Dispatch, getState: () => RootState) => {
  const saved = getState().host;
  setSessionUser(user);
  if (saved.user && saved.user !== user) clearWorkspace(dispatch);
  const database = saved.user === user ? saved.database : '';
  dispatch({ type: UPDATE_HOST, payload: { user, database } });
  dispatch({ type: LOGGED_IN });
  return database;
};

export const restoreSession =
  () =>
  async (dispatch: AppDispatch, getState: () => RootState): Promise<void> => {
    const generation = getSessionGeneration();
    try {
      const response = await axiosClient.get('/database/session', { timeout: 8000 });
      if (generation !== getSessionGeneration()) return;
      const database = acceptSession(response.data.user, dispatch, getState);
      if (database) await dispatch(connectToDatabase(database));
    } catch (error) {
      if (generation === getSessionGeneration() && errorResponse(error)?.status !== 401) {
        dispatch({ type: CONNECT_ERROR, payload: errorMessage(error) });
      }
    }
  };

export const logIn =
  (credentials: { user: string; password: string }) =>
  async (dispatch: AppDispatch, getState: () => RootState): Promise<void> => {
    const generation = beginSessionChange();
    dispatch({ type: CONNECTING });
    try {
      const response = await axiosClient.post('/database/login', credentials);
      if (generation !== getSessionGeneration()) return;
      const database = acceptSession(response.data.user, dispatch, getState);
      if (database) await dispatch(connectToDatabase(database));
    } catch (error) {
      if (generation === getSessionGeneration()) dispatch({ type: CONNECT_ERROR, payload: errorMessage(error) });
    }
  };
