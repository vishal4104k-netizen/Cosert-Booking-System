const { User, ROLES } = require('../models/User');
const { signAccessToken } = require('../middlewares/auth');
const { getPlatformSettings } = require('../services/settingsService');
const { recordAudit } = require('../services/auditService');
const { BadRequestError, ConflictError, UnauthorizedError, ForbiddenError } = require('../utils/errors');

async function register(req, res, next) {
  try {
    const { name, email, password, phone } = req.body;
    const normalizedEmail = email.toLowerCase().trim();

    const existing = await User.findOne({ email: normalizedEmail }).lean();
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    const passwordHash = await User.hashPassword(password);
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      phone: phone || null,
      role: ROLES.CUSTOMER
    });

    const token = signAccessToken(user);
    const settings = await getPlatformSettings();

    await recordAudit({
      actor: user,
      action: 'USER_REGISTERED',
      resourceType: 'User',
      resourceId: user._id,
      req
    });

    res.status(201).json({
      success: true,
      data: {
        token,
        user: {
          _id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          phone: user.phone,
          permissions: settings.rolePermissions?.[user.role] || []
        }
      }
    });
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      throw new BadRequestError('Email and password are required');
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+passwordHash');
    if (!user) {
      throw new UnauthorizedError('Invalid email or password');
    }
    if (!user.isActive) {
      throw new ForbiddenError('Account is deactivated. Contact an administrator.');
    }

    const match = await user.comparePassword(password);
    if (!match) {
      await recordAudit({
        actor: user,
        action: 'USER_LOGIN_FAILED',
        resourceType: 'User',
        resourceId: user._id,
        status: 'FAILURE',
        req
      });
      throw new UnauthorizedError('Invalid email or password');
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = signAccessToken(user);
    const settings = await getPlatformSettings();

    await recordAudit({
      actor: user,
      action: 'USER_LOGGED_IN',
      resourceType: 'User',
      resourceId: user._id,
      req
    });

    res.json({
      success: true,
      data: {
        token,
        user: {
          _id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          phone: user.phone,
          permissions: [
            ...(settings.rolePermissions?.[user.role] || []),
            ...(user.permissions || [])
          ]
        }
      }
    });
  } catch (err) {
    next(err);
  }
}

async function getMe(req, res, next) {
  try {
    const settings = await getPlatformSettings();
    res.json({
      success: true,
      data: {
        user: {
          ...req.user,
          permissions: [
            ...(settings.rolePermissions?.[req.user.role] || []),
            ...(req.user.permissions || [])
          ]
        },
        platformConfig: {
          seatHoldDurationSeconds: settings.seatHoldDurationSeconds,
          maxSeatsPerBooking: settings.maxSeatsPerBooking,
          cancellationCutoffHours: settings.cancellationCutoffHours,
          serviceFeePercent: settings.serviceFeePercent,
          maintenanceMode: settings.maintenanceMode
        }
      }
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { register, login, getMe };
