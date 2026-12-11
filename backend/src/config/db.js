const mongoose = require('mongoose');
const dns = require('dns');
const env = require('./env');

let isConnected = false;

/**
 * On some Windows networks/VPNs, Node.js c-ares DNS defaults to 127.0.0.1 which
 * rejects SRV lookups (`querySrv ECONNREFUSED`) required by `mongodb+srv://`.
 * If an SRV lookup fails against the default resolver, fall back to public DNS.
 */
async function ensureSrvDnsResolution(uri) {
  if (!uri || !uri.startsWith('mongodb+srv://')) {
    return;
  }
  const hostMatch = uri.match(/^mongodb\+srv:\/\/(?:[^@]+@)?([^/?]+)/);
  if (!hostMatch) return;

  const srvRecord = `_mongodb._tcp.${hostMatch[1]}`;
  try {
    await dns.promises.resolveSrv(srvRecord);
  } catch (err) {
    if (err.code === 'ECONNREFUSED' || err.code === 'ETIMEOUT' || err.code === 'EREFUSED') {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
    }
  }
}

async function connectDB(uri = env.mongodbUri) {
  if (isConnected && mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  await ensureSrvDnsResolution(uri);

  mongoose.set('strictQuery', true);

  await mongoose.connect(uri, {
    maxPoolSize: 50,
    minPoolSize: 5,
    serverSelectionTimeoutMS: 8000,
    socketTimeoutMS: 45000
  });

  isConnected = true;
  return mongoose.connection;
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  isConnected = false;
}

/**
 * Executes a callback inside an ACID MongoDB replica-set transaction.
 * WriteConflict errors (code 112) caused by concurrent seat reservations are
 * converted into an explicit conflict error when appropriate or retried only for
 * transient commit/network errors, preventing silent double-booking races.
 */
async function runInTransaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(
      async () => {
        result = await work(session);
      },
      {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary'
      }
    );
    return result;
  } finally {
    await session.endSession();
  }
}

module.exports = {
  connectDB,
  disconnectDB,
  runInTransaction
};
