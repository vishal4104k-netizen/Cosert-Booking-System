const { getRedisClient, isRedisReady } = require('../config/redis');

const memoryCache = new Map();

async function cacheGet(key) {
  const client = getRedisClient();
  if (client && isRedisReady()) {
    try {
      const raw = await client.get(key);
      return raw ? JSON.parse(raw) : null;
    } catch (_err) {
      // fallback to local memory cache
    }
  }
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value;
}

async function cacheSet(key, value, ttlSeconds = 30) {
  const client = getRedisClient();
  if (client && isRedisReady()) {
    try {
      await client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
      return;
    } catch (_err) {
      // fallback to local memory cache
    }
  }
  memoryCache.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000
  });
}

async function cacheDel(key) {
  memoryCache.delete(key);
  const client = getRedisClient();
  if (client && isRedisReady()) {
    try {
      await client.del(key);
    } catch (_err) {
      // ignore
    }
  }
}

async function cacheDelPattern(prefix) {
  for (const k of memoryCache.keys()) {
    if (k.startsWith(prefix)) {
      memoryCache.delete(k);
    }
  }
  const client = getRedisClient();
  if (client && isRedisReady()) {
    try {
      const keys = await client.keys(`${prefix}*`);
      if (keys.length > 0) {
        await client.del(...keys);
      }
    } catch (_err) {
      // ignore
    }
  }
}

module.exports = {
  cacheGet,
  cacheSet,
  cacheDel,
  cacheDelPattern
};
