const mongoose = require('mongoose');

const DEFAULT_ROLE_PERMISSIONS = {
  CUSTOMER: [
    'concerts:read',
    'seats:read',
    'bookings:create',
    'bookings:read:own',
    'bookings:cancel:own',
    'payments:create',
    'tickets:download:own'
  ],
  ADMIN: [
    'concerts:read',
    'concerts:create',
    'concerts:update',
    'concerts:delete',
    'seats:read',
    'seats:configure',
    'bookings:read:all',
    'users:read',
    'users:manage:customers',
    'reports:read'
  ],
  SUPER_ADMIN: [
    'concerts:read',
    'concerts:create',
    'concerts:update',
    'concerts:delete',
    'seats:read',
    'seats:configure',
    'bookings:read:all',
    'users:read',
    'users:manage:customers',
    'users:manage:admins',
    'permissions:manage',
    'reports:read',
    'reports:system',
    'audit_logs:read',
    'settings:manage'
  ]
};

const platformSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'global',
      unique: true,
      required: true
    },
    seatHoldDurationSeconds: {
      type: Number,
      default: 300,
      min: 60,
      max: 1800
    },
    maxSeatsPerBooking: {
      type: Number,
      default: 6,
      min: 1,
      max: 20
    },
    cancellationCutoffHours: {
      type: Number,
      default: 24,
      min: 0,
      max: 720
    },
    serviceFeePercent: {
      type: Number,
      default: 5,
      min: 0,
      max: 30
    },
    maintenanceMode: {
      type: Boolean,
      default: false
    },
    rolePermissions: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({ ...DEFAULT_ROLE_PERMISSIONS })
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

const PlatformSettings = mongoose.model('PlatformSettings', platformSettingsSchema);

module.exports = { PlatformSettings, DEFAULT_ROLE_PERMISSIONS };
