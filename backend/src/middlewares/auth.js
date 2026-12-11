const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { User } = require('../models/User');
const { getPlatformSettings } = require('../services/settingsService');
const { UnauthorizedError, ForbiddenError } = require('../utils/errors');

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      email: user.email
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing or invalid authorization token');
    }

    const token = authHeader.slice(7).trim();
    const decoded = jwt.verify(token, env.jwtSecret);

    const user = await User.findById(decoded.sub).select('-passwordHash').lean();
    if (!user) {
      throw new UnauthorizedError('User account not found');
    }
    if (!user.isActive) {
      throw new ForbiddenError('Your account has been suspended. Please contact support.');
    }

    req.user = user;
    next();
  } catch (err) {
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      return next(new UnauthorizedError('Invalid or expired token'));
    }
    return next(err);
  }
}

function authorizeRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new ForbiddenError(`Role ${req.user.role} is not permitted to perform this action`));
    }
    return next();
  };
}

function authorizePermission(permission) {
  return async (req, _res, next) => {
    try {
      if (!req.user) {
        return next(new UnauthorizedError('Authentication required'));
      }
      if (req.user.role === 'SUPER_ADMIN') {
        return next();
      }
      const settings = await getPlatformSettings();
      const rolePerms = settings.rolePermissions?.[req.user.role] || [];
      const customPerms = req.user.permissions || [];
      if (!rolePerms.includes(permission) && !customPerms.includes(permission)) {
        return next(new ForbiddenError(`Missing required permission: ${permission}`));
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = {
  signAccessToken,
  authenticate,
  authorizeRoles,
  authorizePermission
};
