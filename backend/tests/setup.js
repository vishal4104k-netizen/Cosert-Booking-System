const { MongoMemoryReplSet } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const RedisMock = require('ioredis-mock');
const { connectDB, disconnectDB } = require('../src/config/db');
const { setRedisClient } = require('../src/config/redis');

let replSet;
let redisMock;

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' }
  });
  const uri = replSet.getUri();
  await connectDB(uri);

  // Ensure all unique & partial unique indexes are built before tests run
  await Promise.all(
    Object.values(mongoose.models).map((model) => model.createIndexes())
  );

  redisMock = new RedisMock();
  setRedisClient(redisMock, true);
});

beforeEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
  if (redisMock && typeof redisMock.flushall === 'function') {
    await redisMock.flushall();
  }
  setRedisClient(redisMock, true);
});

afterAll(async () => {
  await disconnectDB();
  if (replSet) {
    await replSet.stop();
  }
});
