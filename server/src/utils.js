import pg from 'pg';

const connect = async (data) => {
  const db = new pg.Client(data);

  try {
    await db.connect();
    return db;
  } catch (err) {
    try {
      await db.end();
    } catch (cleanupError) {
      console.error('Error closing database client after connection failure:', cleanupError);
    }
    throw err;
  }
};

const connectToDatabase = (req) => {
  const data = {
    host: process.env.DATABASE_HOST,
    port: process.env.DATABASE_PORT,
    ...req.databaseCredentials,
    database: req.body.database
  };

  return connect(data);
};

export const connectToPostgres = (credentials) => {
  const data = {
    database: 'postgres',
    ...credentials,
    host: process.env.DATABASE_HOST,
    port: process.env.DATABASE_PORT
  };

  return connect(data);
};

export default connectToDatabase;
