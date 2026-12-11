const Redis = require('ioredis');
const env = require('./env');

let redisClient = null;
let redisHealthy = false;
let everConnected = false;

function getRedisClient() {
  if (!env.redisEnabled) {
    return null;
  }

  if (!redisClient) {
    redisClient = new Redis(env.redisUrl, {
      maxRetriesPerRequest: null, // Required for BullMQ compatibility
      enableReadyCheck: true,
      lazyConnect: true,
      connectTimeout: 2000,
      retryStrategy(times) {
        if (!everConnected && times > 2) {
          return null; // Stop retrying if Redis is not running at startup
        }
        return Math.min(times * 500, 5000);
      }
    });

    redisClient.on('ready', () => {
      everConnected = true;
      redisHealthy = true;
    });

    redisClient.on('error', () => {
      redisHealthy = false;
    });

    redisClient.on('close', () => {
      redisHealthy = false;
    });
  }

  return redisClient;
}

function setRedisClient(mockOrCustomClient, healthy = true) {
  redisClient = mockOrCustomClient;
  redisHealthy = healthy;
}

async function connectRedis() {
  if (!env.redisEnabled) {
    redisHealthy = false;
    return null;
  }
  const client = getRedisClient();
  if (!client) return null;

  try {
    if (client.status === 'wait') {
      await client.connect();
    }
    await client.ping();
    everConnected = true;
    redisHealthy = true;
    return client;
  } catch (_err) {
    redisHealthy = false;
    try {
      client.disconnect();
    } catch (_e) {
      // ignore
    }
    redisClient = null;
    return null;
  }
}

async function disconnectRedis() {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch (_err) {
      redisClient.disconnect();
    }
    redisClient = null;
  }
  redisHealthy = false;
}

function isRedisReady() {
  return Boolean(redisClient && redisHealthy);
}

module.exports = {
  getRedisClient,
  setRedisClient,
  connectRedis,
  disconnectRedis,
  isRedisReady
};
