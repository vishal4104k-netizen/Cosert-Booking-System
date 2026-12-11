const { AuditLog } = require('../models/AuditLog');

async function recordAudit({
  actor = null,
  action,
  resourceType,
  resourceId = null,
  status = 'SUCCESS',
  metadata = {},
  req = null
}) {
  try {
    await AuditLog.create({
      actorId: actor?._id || actor?.id || null,
      actorEmail: actor?.email || 'SYSTEM',
      actorRole: actor?.role || 'SYSTEM',
      action,
      resourceType,
      resourceId: resourceId ? String(resourceId) : null,
      status,
      metadata,
      ipAddress: req?.ip || req?.headers?.['x-forwarded-for'] || null,
      userAgent: req?.headers?.['user-agent'] || null
    });
  } catch (err) {
    // Audit persistence failure should not crash critical payment/booking flows
    if (process.env.NODE_ENV !== 'test') {
      console.error('[AuditLog Error]', err.message);
    }
  }
}

module.exports = { recordAudit };
