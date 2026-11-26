import { randomBytes } from 'crypto';

const cookieName = 'visual_query_session';
const idleLimit = 60 * 60 * 1000;
const absoluteLimit = 12 * 60 * 60 * 1000;
const sessions = new Map();

const removeExpired = (now) => {
  sessions.forEach((session, id) => {
    if (session.idleUntil <= now || session.expiresAt <= now) sessions.delete(id);
  });
};

const cleanup = setInterval(() => removeExpired(Date.now()), 60 * 1000);
cleanup.unref();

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

export const startSession = (req, res, credentials) => {
  sessions.delete(sessionId(req));
  const now = Date.now();
  const id = randomBytes(32).toString('hex');
  sessions.set(id, { credentials, idleUntil: now + idleLimit, expiresAt: now + absoluteLimit });
  res.cookie(cookieName, id, cookieOptions());
};

const isSameUser = (req, session) => {
  const user = req.get('X-Session-User');
  return !user || user === encodeURIComponent(session.credentials.user);
};

export const endSession = (req, res) => {
  const id = sessionId(req);
  const session = sessions.get(id);
  if (session && !isSameUser(req, session)) return false;
  sessions.delete(id);
  res.clearCookie(cookieName, cookieOptions());
  return true;
};

export const rejectSession = res => res.status(401)
  .set('Cache-Control', 'no-store')
  .json({ code: 'SESSION_REQUIRED', message: 'Please sign in again.' });

export const requireSession = (req, res, next) => {
  const id = sessionId(req);
  const session = sessions.get(id);
  const now = Date.now();
  res.set('Cache-Control', 'no-store');
  if (!session || session.idleUntil <= now || session.expiresAt <= now) {
    sessions.delete(id);
    return rejectSession(res);
  }
  if (!isSameUser(req, session)) return rejectSession(res);
  session.idleUntil = Math.min(now + idleLimit, session.expiresAt);
  req.databaseCredentials = session.credentials;
  return next();
};
