const mongoose = require('mongoose');
const { User, ROLES } = require('../models/User');
const { AuditLog } = require('../models/AuditLog');
const { Booking } = require('../models/Booking');
const { Payment } = require('../models/Payment');
const { Concert } = require('../models/Concert');
const { isRedisReady } = require('../config/redis');
const { getPlatformSettings, updatePlatformSettings } = require('../services/settingsService');
const { recordAudit } = require('../services/auditService');
const { BadRequestError, ConflictError, ForbiddenError, NotFoundError } = require('../utils/errors');

async function createAdminUser(req, res, next) {
  try {
    const { name, email, password, role = ROLES.ADMIN, permissions = [] } = req.body;
    if (![ROLES.ADMIN, ROLES.SUPER_ADMIN].includes(role)) {
      throw new BadRequestError('Role must be ADMIN or SUPER_ADMIN');
    }

    const normalizedEmail = email.toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail }).lean();
    if (existing) {
      throw new ConflictError('A user with this email already exists');
    }

    const passwordHash = await User.hashPassword(password);
    const adminUser = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role,
      permissions
    });

    await recordAudit({
      actor: req.user,
      action: 'ADMIN_USER_CREATED',
      resourceType: 'User',
      resourceId: adminUser._id,
      metadata: { email: adminUser.email, role: adminUser.role },
      req
    });

    res.status(201).json({
      success: true,
      data: {
        user: {
          _id: adminUser._id,
          name: adminUser.name,
          email: adminUser.email,
          role: adminUser.role,
          permissions: adminUser.permissions,
          isActive: adminUser.isActive
        }
      }
    });
  } catch (err) {
    next(err);
  }
}

async function updateUserRoleAndPermissions(req, res, next) {
  try {
    const { role, permissions } = req.body;
    const targetUser = await User.findById(req.params.id);
    if (!targetUser) {
      throw new NotFoundError('User not found');
    }
    if (String(targetUser._id) === String(req.user._id)) {
      throw new ForbiddenError('Cannot modify your own Super Admin role');
    }

    const previousRole = targetUser.role;
    if (role) {
      if (!Object.values(ROLES).includes(role)) {
        throw new BadRequestError('Invalid role');
      }
      targetUser.role = role;
    }
    if (Array.isArray(permissions)) {
      targetUser.permissions = permissions;
    }

    await targetUser.save();

    await recordAudit({
      actor: req.user,
      action: 'USER_ROLE_PERMISSIONS_UPDATED',
      resourceType: 'User',
      resourceId: targetUser._id,
      metadata: { previousRole, newRole: targetUser.role, permissions: targetUser.permissions },
      req
    });

    res.json({
      success: true,
      data: {
        user: {
          _id: targetUser._id,
          name: targetUser.name,
          email: targetUser.email,
          role: targetUser.role,
          permissions: targetUser.permissions,
          isActive: targetUser.isActive
        }
      }
    });
  } catch (err) {
    next(err);
  }
}

async function getAuditLogs(req, res, next) {
  try {
    const { action, resourceType, actorEmail, page = 1, limit = 40 } = req.query;
    const query = {};
    if (action) query.action = new RegExp(action.trim(), 'i');
    if (resourceType) query.resourceType = resourceType;
    if (actorEmail) query.actorEmail = new RegExp(actorEmail.trim(), 'i');

    const safeLimit = Math.min(Number(limit) || 40, 100);
    const skip = (Math.max(Number(page) || 1, 1) - 1) * safeLimit;

    const [logs, total] = await Promise.all([
      AuditLog.find(query).sort({ createdAt: -1 }).skip(skip).limit(safeLimit).lean(),
      AuditLog.countDocuments(query)
    ]);

    res.json({
      success: true,
      data: {
        logs,
        pagination: { page: Number(page), limit: safeLimit, total, totalPages: Math.ceil(total / safeLimit) }
      }
    });
  } catch (err) {
    next(err);
  }
}

async function getSettings(req, res, next) {
  try {
    const settings = await getPlatformSettings();
    res.json({
      success: true,
      data: { settings }
    });
  } catch (err) {
    next(err);
  }
}

async function patchSettings(req, res, next) {
  try {
    const settings = await updatePlatformSettings(req.body, req.user._id);

    await recordAudit({
      actor: req.user,
      action: 'PLATFORM_SETTINGS_UPDATED',
      resourceType: 'PlatformSettings',
      resourceId: settings._id,
      metadata: { updates: req.body },
      req
    });

    res.json({
      success: true,
      data: { settings }
    });
  } catch (err) {
    next(err);
  }
}

async function getSystemReports(req, res, next) {
  try {
    const [usersByRole, totalBookings, totalPayments, totalConcerts, recentFailures] = await Promise.all([
      User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
      Booking.countDocuments(),
      Payment.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } }
      ]),
      Concert.countDocuments(),
      AuditLog.countDocuments({ status: 'FAILURE' })
    ]);

    res.json({
      success: true,
      data: {
        infrastructure: {
          mongoConnected: mongoose.connection.readyState === 1,
          redisConnected: isRedisReady(),
          nodeVersion: process.version,
          uptimeSeconds: Math.round(process.uptime())
        },
        metrics: {
          usersByRole,
          totalConcerts,
          totalBookings,
          paymentsByStatus: paymentStatsMap(totalPayments),
          auditFailures: recentFailures
        }
      }
    });
  } catch (err) {
    next(err);
  }
}

function paymentStatsMap(rows) {
  const out = {};
  for (const r of rows) {
    out[r._id] = { count: r.count, amount: r.amount };
  }
  return out;
}

module.exports = {
  createAdminUser,
  updateUserRoleAndPermissions,
  getAuditLogs,
  getSettings,
  patchSettings,
  getSystemReports
};
