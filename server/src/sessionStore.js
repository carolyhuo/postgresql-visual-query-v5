import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const sessions = new Map();

const memoryStore = {
  async set (id, session, idleUntil) {
    sessions.set(id, { session, idleUntil });
  },
  async get (id) {
    const entry = sessions.get(id);
    return entry && entry.idleUntil > Date.now() ? entry.session : null;
  },
  async touch (id, idleUntil) {
    const entry = sessions.get(id);
    if (!entry || entry.idleUntil <= Date.now()) return false;
    entry.idleUntil = Math.max(entry.idleUntil, idleUntil);
    return true;
  },
  async delete (id) {
    sessions.delete(id);
  }
};

const cleanup = setInterval(() => {
  const now = Date.now();
  sessions.forEach((entry, id) => {
    if (entry.idleUntil <= now) sessions.delete(id);
  });
}, 60000);
cleanup.unref();

const unavailable = () => Object.assign(new Error('Session storage is unavailable.'), { status: 503 });

const redisStore = (url, token, key) => {
  const command = async (...args) => {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) throw unavailable();
      const body = await response.json();
      if (body.error || !Object.hasOwn(body, 'result')) throw unavailable();
      return body.result;
    } catch (error) {
      throw unavailable();
    }
  };

  const redisKey = id => `visual-query:session:v1:${id}`;

  return {
    async set (id, session, idleUntil) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(id));
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(session), 'utf8'), cipher.final()]);
      const value = Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
      await command('SET', redisKey(id), value, 'PXAT', idleUntil);
    },
    async get (id) {
      const value = await command('GET', redisKey(id));
      if (value === null) return null;
      try {
        const payload = Buffer.from(value, 'base64');
        const decipher = createDecipheriv('aes-256-gcm', key, payload.subarray(0, 12));
        decipher.setAAD(Buffer.from(id));
        decipher.setAuthTag(payload.subarray(12, 28));
        const plaintext = Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]);
        return JSON.parse(plaintext.toString('utf8'));
      } catch (error) {
        throw unavailable();
      }
    },
    async touch (id, idleUntil) {
      // Only extend existing sessions. A concurrent logout must not revive a session.
      const ttl = await command('EVAL', `
        local expiry = redis.call('PEXPIRETIME', KEYS[1])
        if expiry < 0 then return 0 end
        if expiry < tonumber(ARGV[1]) then
          redis.call('PEXPIREAT', KEYS[1], ARGV[1])
        end
        return 1
      `, 1, redisKey(id), idleUntil);
      return ttl === 1;
    },
    async delete (id) {
      await command('DEL', redisKey(id));
    }
  };
};

export default () => {
  const { SESSION_ENCRYPTION_KEY: encryptionKey, VERCEL: vercel } = process.env;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (!vercel && !url && !token && !encryptionKey) return memoryStore;
  if (!url || !url.startsWith('https://') || !token || !/^[a-f0-9]{64}$/i.test(encryptionKey || '')) {
    throw unavailable();
  }
  return redisStore(url, token, Buffer.from(encryptionKey, 'hex'));
};
