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

const databaseOptions = () => {
  const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  const endpoint = connectionString && URL.canParse(connectionString)
    ? new URL(connectionString)
    : null;
  const port = endpoint && endpoint.port;
  // Use the integration URL for the address. Authenticate as the signed-in user.
  return {
    host: process.env.DATABASE_HOST || (endpoint && endpoint.hostname) || undefined,
    port: process.env.DATABASE_PORT || port || undefined,
    ssl: endpoint && ['require', 'verify-ca', 'verify-full'].includes(endpoint.searchParams.get('sslmode'))
      ? true
      : undefined
  };
};

const connectToDatabase = (req) => {
  const { database } = req.body;
  const configuredDatabase = process.env.DATABASE_PILOT_NAME;
  if (configuredDatabase && database !== configuredDatabase) {
    throw Object.assign(new Error('Database is not available in this deployment.'), { status: 400 });
  }
  return connect({ ...databaseOptions(), ...req.databaseCredentials, database });
};

export const connectToPostgres = (credentials) => {
  const database = process.env.DATABASE_PILOT_NAME || 'postgres';
  return connect({ ...databaseOptions(), ...credentials, database });
};

export default connectToDatabase;
