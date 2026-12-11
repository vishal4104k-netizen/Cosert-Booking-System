const { getRedisClient, isRedisReady } = require('../config/redis');

/**
 * Atomic all-or-nothing multi-seat lock acquisition in Redis.
 * Ensures no partial locks are acquired if any requested seat is held by another user.
 */
const ACQUIRE_MULTI_LOCK_LUA = `
  local lockVal = ARGV[1]
  local ttlMs = tonumber(ARGV[2])
  for i = 1, #KEYS do
    local existing = redis.call('GET', KEYS[i])
    if existing and existing ~= lockVal then
      return 0
    end
  end
  for i = 1, #KEYS do
    redis.call('SET', KEYS[i], lockVal, 'PX', ttlMs)
  end
  return 1
`;

/**
 * Ownership-verified lock release in Redis.
 * Prevents User A (or a stale expiration job) from deleting User B's newly acquired lock.
 */
const RELEASE_MULTI_LOCK_LUA = `
  local expectedVal = ARGV[1]
  local released = 0
  for i = 1, #KEYS do
    local current = redis.call('GET', KEYS[i])
    if current == expectedVal then
      redis.call('DEL', KEYS[i])
      released = released + 1
    end
  end
  return released
`;

function buildSeatLockKey(concertId, seatId) {
  return `lock:concert:${concertId}:seat:${seatId}`;
}

function buildLockValue(userId, holdToken) {
  return `${userId}:${holdToken}`;
}

/**
 * Acquires atomic Redis locks for all requested seats.
 * Falls back gracefully when Redis is unavailable (degraded mode), because
 * MongoDB conditional updates & transactions remain the authoritative source of truth.
 */
async function acquireSeatLocks({ concertId, seatIds, userId, holdToken, ttlMs }) {
  const client = getRedisClient();
  if (!client || !isRedisReady()) {
    return { acquired: true, degraded: true };
  }

  const keys = seatIds.map((id) => buildSeatLockKey(concertId, id.toString()));
  const lockValue = buildLockValue(userId.toString(), holdToken);

  try {
    const result = await client.eval(ACQUIRE_MULTI_LOCK_LUA, keys.length, ...keys, lockValue, String(ttlMs));
    return {
      acquired: Number(result) === 1,
      degraded: false
    };
  } catch (_err) {
    // If Redis fails mid-operation, degrade cleanly to MongoDB authoritative locking
    return { acquired: true, degraded: true };
  }
}

/**
 * Safely releases Redis locks only if the stored value matches userId:holdToken.
 */
async function releaseSeatLocks({ concertId, seatIds, userId, holdToken }) {
  const client = getRedisClient();
  if (!client || !isRedisReady() || !seatIds.length) {
    return 0;
  }

  const keys = seatIds.map((id) => buildSeatLockKey(concertId, id.toString()));
  const expectedValue = buildLockValue(userId.toString(), holdToken);

  try {
    const released = await client.eval(RELEASE_MULTI_LOCK_LUA, keys.length, ...keys, expectedValue);
    return Number(released) || 0;
  } catch (_err) {
    return 0;
  }
}

/**
 * Reads active Redis lock owners for a batch of seats (optional fast pre-check/telemetry).
 */
async function getSeatLockOwners({ concertId, seatIds }) {
  const client = getRedisClient();
  if (!client || !isRedisReady() || !seatIds.length) {
    return {};
  }
  const keys = seatIds.map((id) => buildSeatLockKey(concertId, id.toString()));
  try {
    const values = await client.mget(...keys);
    const map = {};
    seatIds.forEach((id, idx) => {
      if (values[idx]) {
        map[id.toString()] = values[idx];
      }
    });
    return map;
  } catch (_err) {
    return {};
  }
}

module.exports = {
  buildSeatLockKey,
  buildLockValue,
  acquireSeatLocks,
  releaseSeatLocks,
  getSeatLockOwners
};
