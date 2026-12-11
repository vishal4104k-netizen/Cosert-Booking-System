const http = require('http');
const env = require('./config/env');
const { connectDB, disconnectDB, isUsingInMemoryFallback } = require('./config/db');
const { connectRedis, disconnectRedis } = require('./config/redis');
const { initSocket } = require('./services/socketService');
const { initQueues, closeQueues } = require('./queues/bookingQueue');
const { seedDatabase } = require('./scripts/seed');
const app = require('./app');

async function startServer() {
  try {
    await connectDB();
    if (isUsingInMemoryFallback()) {
      console.warn('[MongoDB] Running in development in-memory Replica Set mode (data resets on restart)');
      await seedDatabase();
    } else {
      console.log('[MongoDB] Connected successfully');
    }

    const redis = await connectRedis();
    if (redis) {
      console.log('[Redis] Connected successfully');
    } else {
      console.warn('[Redis] Unavailable — running in MongoDB-authoritative degraded mode');
    }

    const server = http.createServer(app);
    initSocket(server);
    await initQueues();

    server.listen(env.port, () => {
      console.log(`[Server] Listening on http://localhost:${env.port} (${env.nodeEnv})`);
    });

    const shutdown = async (signal) => {
      console.log(`\n[Server] ${signal} received, shutting down gracefully...`);
      await closeQueues();
      await disconnectRedis();
      await disconnectDB();
      server.close(() => {
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    console.error('[Startup Error]', err);
    process.exit(1);
  }
}

startServer();
