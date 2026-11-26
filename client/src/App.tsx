import React, { useEffect, useState } from 'react';
import { Provider } from 'react-redux';
import { Redirect, Route, Router } from 'react-router-dom';
import history from './utils/history';
import store from './store';
import LandingPage from './routes/LandingPage';
import QueryPage from './routes/QueryPage';
import { useAppDispatch, useAppSelector } from './hooks';
import { restoreSession } from './actions/databaseActions';
import { translations } from './utils/translations';
// Import React Flow styles for global usage
import '@xyflow/react/dist/style.css';

const SessionRoutes: React.FC = () => {
  const dispatch = useAppDispatch();
  const [ready, setReady] = useState(false);
  const connected = useAppSelector((state) => state.host.loggedIn && state.host.connected);
  const language = useAppSelector((state) => state.settings.language);
  useEffect(() => {
    let mounted = true;
    Promise.resolve(dispatch(restoreSession()))
      .catch(() => undefined)
      .finally(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, [dispatch]);
  if (!ready) return <p role="status" className="p-3">{translations[language.code].loginForm.connecting}</p>;
  return (
    <Router history={history}>
      <Route exact path="/" component={LandingPage} />
      <Route exact path="/query" render={() => connected ? <QueryPage /> : <Redirect to="/" />} />
    </Router>
  );
};

const App: React.FC = () => (
  <Provider store={store}>
    <SessionRoutes />
  </Provider>
);

export default App;
