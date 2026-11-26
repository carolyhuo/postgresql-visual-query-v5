import { configureStore } from '@reduxjs/toolkit';
import { logger } from 'redux-logger';
import rootReducer from './reducers';

const withoutCredentials = (state: any) => {
  if (!state || typeof state !== 'object' || !state.host || typeof state.host !== 'object') {
    return state;
  }

  const host = { ...state.host };
  delete host.password;
  return { ...state, host };
};

const saveToSessionStorage = (state: any) => {
  try {
    sessionStorage.setItem('state', JSON.stringify(withoutCredentials(state)));
  } catch (e) {
    console.error('Could not save state:', e);
  }
};

// Function to load state from session storage
export const loadFromSessionStorage = () => {
  try {
    const serializedState = sessionStorage.getItem('state');
    if (!serializedState) {
      return undefined;
    }

    const state = withoutCredentials(JSON.parse(serializedState));
    if (state?.host) {
      state.host.loggedIn = false;
      state.host.connected = false;
      state.host.connecting = false;
      state.host.error = '';
    }
    if (state?.query) state.query.querying = false;
    return state;
  } catch (e) {
    console.error('Could not load state:', e);
    return undefined;
  }
};

const persistedState = loadFromSessionStorage();

const store = configureStore({
  reducer: rootReducer,
  preloadedState: persistedState,
  middleware: (getDefaultMiddleware) =>
    process.env.NODE_ENV === 'development' ? getDefaultMiddleware().concat(logger) : getDefaultMiddleware(),
});

// Subscribe to store changes to persist state
store.subscribe(() => saveToSessionStorage(store.getState()));

// Infer the `RootState` and `AppDispatch` types from the store itself
export type AppStore = typeof store;
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export default store;
