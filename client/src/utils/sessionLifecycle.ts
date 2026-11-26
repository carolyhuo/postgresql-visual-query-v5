let sessionGeneration = 0;
let connectionGeneration = 0;
let sessionUser = '';

export const getSessionUser = () => sessionUser;
export const setSessionUser = (user: string) => { sessionUser = user; };

export const getSessionGeneration = () => sessionGeneration;
export const getConnectionGeneration = () => connectionGeneration;

export const invalidateConnection = () => {
  connectionGeneration += 1;
  return connectionGeneration;
};

export const beginSessionChange = () => {
  invalidateConnection();
  sessionGeneration += 1;
  return sessionGeneration;
};
