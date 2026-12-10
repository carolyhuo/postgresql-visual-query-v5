import Router from 'express-promise-router';
// eslint-disable-next-line import/extensions
import connectToDatabase, { connectToPostgres } from '../utils.js';
// eslint-disable-next-line import/extensions
import queries from '../queries.js';
import {
  endSession, rejectSession, requireSession, startSession
} from '../session.js'; // eslint-disable-line import/extensions

const router = new Router();

const sendDatabaseError = (res, err) => {
  const status = {
    ENOTFOUND: 502,
    ETIMEDOUT: 504,
    28000: 401,
    '28P01': 401
  }[err.code] || err.status || 500;
  const message = {
    ENOTFOUND: 'Error: Host not found (code: ENOTFOUND)',
    ETIMEDOUT: 'Error: Connection timed out (code: ETIMEDOUT)',
    28000: 'Invalid username or password',
    '28P01': 'Invalid username or password'
  }[err.code] || (err.status === 400 ? err.message : 'An unexpected error occurred');

  console.error('Database request failed:', err);
  if (!res.headersSent) {
    res.status(status).json({ message });
  }
};

const sendResult = (req, res, result) => res.json(result);
const withDatabase = (connect, handler, onSuccess = sendResult) => async (req, res) => {
  let db;
  let result;
  let error;

  try {
    db = await connect(req);
    result = await handler(db);
  } catch (err) {
    error = err;
  } finally {
    if (db) {
      try {
        await db.end();
      } catch (err) {
        if (error) {
          console.error('Error closing database client:', err);
        } else {
          error = err;
        }
      }
    }
  }

  if (error) {
    return sendDatabaseError(res, error);
  }
  return onSuccess(req, res, result);
};

router.post('/login', (req, res, next) => {
  const { user, password } = req.body || {};
  res.set('Cache-Control', 'no-store');
  if (typeof user !== 'string' || !user || typeof password !== 'string') {
    return res.status(400).json({ message: 'Username and password are required.' });
  }
  req.databaseCredentials = { user, password };
  return next();
}, withDatabase(
  req => connectToPostgres(req.databaseCredentials),
  async () => undefined,
  async (req, res) => {
    await startSession(req, res, req.databaseCredentials);
    return res.json({ user: req.databaseCredentials.user });
  }
));

router.post('/logout', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!await endSession(req, res)) return rejectSession(res);
  return res.status(204).end();
});

router.use(requireSession);
router.get('/session', (req, res) => res.json({ user: req.databaseCredentials.user }));

const connectToSystemDatabase = req => connectToPostgres(req.databaseCredentials);

router.post(
  '/tables',
  withDatabase(connectToDatabase, async (db) => {
    const queryRes = await db.query(queries.postgre.tables);
    return queryRes;
  })
);

router.post(
  '/constraints',
  withDatabase(connectToDatabase, async (db) => {
    const queryRes = await db.query(queries.postgre.constraints);
    return queryRes;
  })
);

router.post(
  '/columns',
  withDatabase(connectToDatabase, async (db) => {
    const queryRes = await db.query(queries.postgre.columns);
    return queryRes;
  })
);

router.post(
  '/databases',
  withDatabase(connectToSystemDatabase, async (db) => {
    const queryRes = await db.query(queries.postgre.databases);
    if (queryRes.rows) {
      queryRes.rows = queryRes.rows
        .sort((a, b) => a.Name.localeCompare(b.Name))
        .filter(row => (process.env.DATABASE_PILOT_NAME
          ? row.Name === process.env.DATABASE_PILOT_NAME
          : !['postgres', 'template0', 'template1'].includes(row.Name)));
    }
    return queryRes;
  })
);

router.post(
  '/version',
  withDatabase(connectToSystemDatabase, async (db) => {
    const queryRes = await db.query(queries.postgre.databaseVersion);
    return queryRes.rows[0];
  })
);

router.post(
  '/reserved-keywords',
  withDatabase(connectToSystemDatabase, async (db) => {
    const queryRes = await db.query(queries.postgre.reservedKeywords);
    return queryRes.rows.filter(row => row.catdesc !== 'unreserved');
  })
);

export default router;
