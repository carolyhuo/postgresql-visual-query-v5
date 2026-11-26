import Router from 'express-promise-router';
// eslint-disable-next-line import/extensions
import connectToDatabase, { connectToPostgres } from '../utils.js';
// eslint-disable-next-line import/extensions
import queries from '../queries.js';

const router = new Router();

const sendDatabaseError = (res, err) => {
  const status = {
    ENOTFOUND: 502,
    ETIMEDOUT: 504,
    28000: 401,
    '28P01': 401
  }[err.code] || 500;
  const message = {
    ENOTFOUND: 'Error: Host not found (code: ENOTFOUND)',
    ETIMEDOUT: 'Error: Connection timed out (code: ETIMEDOUT)',
    28000: 'Invalid username or password',
    '28P01': 'Invalid username or password'
  }[err.code] || 'An unexpected error occurred';

  console.error('Database request failed:', err);
  if (!res.headersSent) {
    res.status(status).json({ message });
  }
};

const withDatabase = (connect, handler) => async (req, res) => {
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
  return res.json(result);
};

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
  withDatabase(connectToPostgres, async (db) => {
    const queryRes = await db.query(queries.postgre.databases);
    if (queryRes.rows) {
      queryRes.rows = queryRes.rows
        .sort((a, b) => a.Name.localeCompare(b.Name))
        .filter(row => !['postgres', 'template0', 'template1'].includes(row.Name));
    }
    return queryRes;
  })
);

router.post(
  '/login',
  withDatabase(connectToPostgres, async () => ({ connected: true }))
);

router.post(
  '/version',
  withDatabase(connectToPostgres, async (db) => {
    const queryRes = await db.query(queries.postgre.databaseVersion);
    return queryRes.rows[0];
  })
);

router.post(
  '/reserved-keywords',
  withDatabase(connectToPostgres, async (db) => {
    const queryRes = await db.query(queries.postgre.reservedKeywords);
    return queryRes.rows.filter(row => row.catdesc !== 'unreserved');
  })
);

export default router;
