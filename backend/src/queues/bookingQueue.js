const { Queue, Worker } = require('bullmq');
const env = require('../config/env');
const { isRedisReady } = require('../config/redis');
const { releaseBookingIfExpired, sweepExpiredHolds } = require('../services/expirationService');

let expirationQueue = null;
let expirationWorker = null;
let fallbackInterval = null;

function getConnectionOptions() {
  const url = new URL(env.redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password || undefined,
    maxRetriesPerRequest: null
  };
}

async function initQueues() {
  if (env.nodeEnv === 'test') {
    return;
  }

  if (env.redisEnabled && isRedisReady()) {
    try {
      const connection = getConnectionOptions();
      expirationQueue = new Queue('booking-expiration', { connection });

      expirationWorker = new Worker(
        'booking-expiration',
        async (job) => {
          if (job.name === 'release-expired-booking') {
            return releaseBookingIfExpired(job.data.bookingId);
          }
          if (job.name === 'sweep-expired-holds') {
            return sweepExpiredHolds();
          }
          return null;
        },
        { connection, concurrency: 10 }
      );

      expirationWorker.on('error', (err) => {
        console.error('[BullMQ Worker Error]', err.message);
      });

      // Repeatable sweeper job every 15s inside BullMQ
      await expirationQueue.add(
        'sweep-expired-holds',
        {},
        {
          repeat: { every: env.expirationSweepIntervalMs },
          removeOnComplete: 50,
          removeOnFail: 50
        }
      );
    } catch (err) {
      console.warn('[BullMQ] Falling back to in-process sweeper:', err.message);
    }
  }

  // Always run lightweight fallback sweeper in case Redis/BullMQ restarts
  if (!fallbackInterval) {
    fallbackInterval = setInterval(() => {
      sweepExpiredHolds().catch((err) => {
        console.error('[Sweeper Error]', err.message);
      });
    }, env.expirationSweepIntervalMs);
    if (fallbackInterval.unref) fallbackInterval.unref();
  }
}

async function scheduleHoldExpiration(bookingId, delayMs) {
  if (!expirationQueue || !isRedisReady()) {
    return null;
  }
  try {
    return await expirationQueue.add(
      'release-expired-booking',
      { bookingId: String(bookingId) },
      {
        delay: Math.max(1000, delayMs + 500),
        jobId: `expire-booking-${bookingId}`,
        removeOnComplete: true,
        removeOnFail: 25
      }
    );
  } catch (_err) {
    return null;
  }
}

async function closeQueues() {
  if (fallbackInterval) {
    clearInterval(fallbackInterval);
    fallbackInterval = null;
  }
  if (expirationWorker) {
    await expirationWorker.close();
    expirationWorker = null;
  }
  if (expirationQueue) {
    await expirationQueue.close();
    expirationQueue = null;
  }
}

module.exports = {
  initQueues,
  scheduleHoldExpiration,
  closeQueues
};
