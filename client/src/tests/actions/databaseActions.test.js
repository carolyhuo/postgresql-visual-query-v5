import moxios from 'moxios';
import thunk from 'redux-thunk';
import promise from 'redux-promise-middleware';
import configureMockStore from 'redux-mock-store';
import axiosClient from '../../utils/axiosClient';
import * as actions from '../../actions/databaseActions';
import { INITIAL_STATE } from '../../reducers/databaseReducer';
import { CONNECTING, LOGGED_IN, logout } from '../../actions/hostActions';
import { configureStore } from '@reduxjs/toolkit';
import rootReducer from '../../reducers';
import { loadFromSessionStorage } from '../../store';

const middlewares = [thunk, promise];
const mockStore = configureMockStore(middlewares);

describe('database actions', () => {
  let store;

  beforeEach(() => {
    store = mockStore(INITIAL_STATE);
    moxios.install(axiosClient);
  });

  afterEach(() => moxios.uninstall(axiosClient));

  test('should create an action to update search expression', () => {
    const expr = '#BASE_TABLE';
    const action = {
      type: actions.UPDATE_SEARCH_EXPR,
      payload: expr,
    };

    expect(actions.search(expr)).toEqual(action);
  });

  test('should create an action to change selected schema', () => {
    const schema = 'public';
    const action = {
      type: actions.CHANGE_SELECTED_SCHEMA,
      payload: schema,
    };

    expect(actions.changeSelectedSchema(schema)).toEqual(action);
  });

  test('loads database metadata without sending credentials', async () => {
    const post = jest.spyOn(axiosClient, 'post').mockResolvedValue({ data: { rows: [] } });
    const state = rootReducer(undefined, { type: '@@test' });
    store = mockStore(state);
    try {
      await store.dispatch(actions.connectToDatabase('world'));
      expect(store.getActions()[0]).toEqual({ type: CONNECTING });
      expect(store.getActions()).toContainEqual({ type: 'CONNECTED' });
      expect(post.mock.calls).toEqual([
        ['/database/tables', { database: 'world' }],
        ['/database/columns', { database: 'world' }],
        ['/database/constraints', { database: 'world' }],
      ]);
    } finally {
      post.mockRestore();
    }
  });
});

test('reload clears stale connection flags and retains the selected database for session restoration', () => {
  try {
    sessionStorage.setItem('state', JSON.stringify({
      host: { user: 'analyst', database: 'world', loggedIn: true, connected: false, connecting: true, password: 'obsolete' },
    }));
    expect(loadFromSessionStorage().host).toEqual({
      user: 'analyst', database: 'world', loggedIn: false, connected: false, connecting: false, error: '',
    });
  } finally {
    sessionStorage.removeItem('state');
  }
});

test('restores the session and reconnects to the saved database', async () => {
  const base = rootReducer(undefined, { type: '@@test' });
  const sessionStore = configureStore({
    reducer: rootReducer,
    preloadedState: { ...base, host: { ...base.host, user: 'analyst', database: 'world' } },
  });
  const session = jest.spyOn(axiosClient, 'get').mockResolvedValue({ data: { user: 'analyst' } });
  const metadata = jest.spyOn(axiosClient, 'post').mockResolvedValue({ data: { rows: [] } });
  try {
    await sessionStore.dispatch(actions.restoreSession());
    expect(sessionStore.getState().host).toMatchObject({ loggedIn: true, connected: true, database: 'world' });
    expect(session).toHaveBeenCalledWith('/database/session', expect.any(Object));
    expect(metadata).toHaveBeenCalledWith('/database/tables', { database: 'world' });
  } finally {
    session.mockRestore();
    metadata.mockRestore();
  }
});

test('a delayed database list cannot restore a logged-out session', async () => {
  const sessionStore = configureStore({ reducer: rootReducer });
  sessionStore.dispatch({ type: LOGGED_IN });
  let complete;
  const post = jest.spyOn(axiosClient, 'post').mockImplementation((path) => (
    path === '/database/databases'
      ? new Promise((resolve) => { complete = resolve; })
      : Promise.resolve({ status: 204 })
  ));
  try {
    const pending = sessionStore.dispatch(actions.fetchAvailableDatabases());
    await sessionStore.dispatch(logout());
    complete({ data: { rows: [{ Name: 'world' }] } });
    await pending;
    expect(sessionStore.getState().host.loggedIn).toBe(false);
    expect(sessionStore.getState().database.availableDatabases || []).toEqual([]);
  } finally {
    post.mockRestore();
  }
});
