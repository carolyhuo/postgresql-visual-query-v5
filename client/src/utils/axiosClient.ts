import axios from 'axios';
import { getSessionUser } from './sessionLifecycle';

const axiosClient = axios.create({
  baseURL: process.env.REACT_APP_API_URL,
  withCredentials: true,
  timeout: 30000,
  headers: {
    'Accept-Version': 1,
    Accept: 'application/json',
    'Content-Type': 'application/json; charset=utf-8',
  },
});

axiosClient.interceptors.request.use((config) => {
  const user = getSessionUser();
  const requestUrl = (config.url || '').split(/[?#]/)[0];
  const isSessionEndpoint = requestUrl === '/database/login'
    || requestUrl === '/database/session'
    || requestUrl.endsWith('/database/login')
    || requestUrl.endsWith('/database/session');

  if (user && !isSessionEndpoint) {
    config.headers = { ...config.headers, 'X-Session-User': encodeURIComponent(user) };
  } else {
    const headers = { ...config.headers } as Record<string, unknown>;
    delete headers['X-Session-User'];
    delete headers['x-session-user'];
    config.headers = headers;
  }
  return config;
});

export default axiosClient;
