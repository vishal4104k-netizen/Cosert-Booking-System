const { PlatformSettings, DEFAULT_ROLE_PERMISSIONS } = require('../models/PlatformSettings');
const env = require('../config/env');
const { cacheGet, cacheSet, cacheDel } = require('./cacheService');

const SETTINGS_CACHE_KEY = 'platform:settings:global';

async function getPlatformSettings() {
  const cached = await cacheGet(SETTINGS_CACHE_KEY);
  if (cached) return cached;

  let settings = await PlatformSettings.findOne({ key: 'global' }).lean();
  if (!settings) {
    settings = await PlatformSettings.create({
      key: 'global',
      seatHoldDurationSeconds: env.seatHoldDurationSeconds,
      maxSeatsPerBooking: env.maxSeatsPerBooking,
      cancellationCutoffHours: env.cancellationCutoffHours,
      serviceFeePercent: env.serviceFeePercent,
      maintenanceMode: false,
      rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS }
    });
    settings = settings.toObject();
  }

  await cacheSet(SETTINGS_CACHE_KEY, settings, 30);
  return settings;
}

async function updatePlatformSettings(updates, actorId) {
  const allowed = {};
  const fields = [
    'seatHoldDurationSeconds',
    'maxSeatsPerBooking',
    'cancellationCutoffHours',
    'serviceFeePercent',
    'maintenanceMode',
    'rolePermissions'
  ];

  for (const field of fields) {
    if (updates[field] !== undefined) {
      allowed[field] = updates[field];
    }
  }
  allowed.updatedBy = actorId;

  const settings = await PlatformSettings.findOneAndUpdate(
    { key: 'global' },
    { $set: allowed },
    { new: true, upsert: true, runValidators: true }
  ).lean();

  await cacheDel(SETTINGS_CACHE_KEY);
  return settings;
}

module.exports = {
  getPlatformSettings,
  updatePlatformSettings
};
