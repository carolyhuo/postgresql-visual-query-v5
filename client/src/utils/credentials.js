let connectionCredentials = null;

export const setConnectionCredentials = (credentials) => {
  connectionCredentials = credentials;
};

export const getConnectionCredentials = () => {
  if (!connectionCredentials) {
    throw new Error('Database credentials are unavailable. Please log in again.');
  }

  return connectionCredentials;
};

export const clearConnectionCredentials = () => {
  connectionCredentials = null;
};
