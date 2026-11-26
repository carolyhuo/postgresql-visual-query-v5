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
    user: req.body.user,
    password: req.body.password,
    database: req.body.database
  };

  return connect(data);
};

export const connectToPostgres = (req) => {
  const data = {
    database: 'postgres',
    user: req.body.user,
    password: req.body.password,
    host: process.env.DATABASE_HOST,
    port: process.env.DATABASE_PORT
  };

  return connect(data);
};

export default connectToDatabase;
