const rateLimit = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const { getRedisClient, isRedisReady } = require('../config/redis');

function createRateLimiter({ windowMs = 60000, max = 120, prefix = 'rl:api:' }) {
  if (process.env.NODE_ENV === 'test') {
    return (_req, _res, next) => next();
  }

  const options = {
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests, please slow down and try again shortly.'
      }
    }
  };

  const client = getRedisClient();
  if (client && isRedisReady()) {
    options.store = new RedisStore({
      sendCommand: (...args) => client.call(...args),
      prefix
    });
  }

  return rateLimit(options);
}

module.exports = { createRateLimiter };
