import { randomBytes } from 'crypto';
import getSessionStore from './sessionStore.js'; // eslint-disable-line import/extensions

const cookieName = 'visual_query_session';
const idleLimit = 60 * 60 * 1000;
const absoluteLimit = 12 * 60 * 60 * 1000;

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.SESSION_COOKIE_SECURE === 'true' ||
    (process.env.SESSION_COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production'),
  path: '/'
});

const getId = req => (req.headers.cookie || '').split(';')
  .map(part => part.trim())
  .find(part => part.startsWith(`${cookieName}=`));

const sessionId = (req) => {
  const cookie = getId(req);
  const id = cookie && cookie.slice(cookieName.length + 1);
  return id && /^[a-f0-9]{64}$/.test(id) ? id : undefined;
};

export const startSession = async (req, res, credentials) => {
  const store = getSessionStore();
  const previousId = sessionId(req);
  if (previousId) await store.delete(previousId);
  const now = Date.now();
  const id = randomBytes(32).toString('hex');
  await store.set(id, { credentials, expiresAt: now + absoluteLimit }, now + idleLimit);
  res.cookie(cookieName, id, cookieOptions());
};

const isSameUser = (req, session) => {
  const user = req.get('X-Session-User');
  return !user || user === encodeURIComponent(session.credentials.user);
};

export const endSession = async (req, res) => {
  const id = sessionId(req);
  if (id) {
    const store = getSessionStore();
    const session = await store.get(id);
    if (session && !isSameUser(req, session)) return false;
    await store.delete(id);
  }
  res.clearCookie(cookieName, cookieOptions());
  return true;
};

export const rejectSession = res => res.status(401)
  .set('Cache-Control', 'no-store')
  .json({ code: 'SESSION_REQUIRED', message: 'Please sign in again.' });

export const requireSession = async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const id = sessionId(req);
  if (!id) return rejectSession(res);

  const store = getSessionStore();
  const session = await store.get(id);
  const now = Date.now();
  if (!session || session.expiresAt <= now || !isSameUser(req, session)) {
    return rejectSession(res);
  }

  if (!await store.touch(id, Math.min(now + idleLimit, session.expiresAt))) {
    return rejectSession(res);
  }
  req.databaseCredentials = session.credentials;
  return next();
};
