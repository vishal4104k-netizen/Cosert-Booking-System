const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    actorEmail: {
      type: String,
      default: 'SYSTEM'
    },
    actorRole: {
      type: String,
      default: 'SYSTEM'
    },
    action: {
      type: String,
      required: true,
      trim: true
    },
    resourceType: {
      type: String,
      required: true,
      trim: true
    },
    resourceId: {
      type: String,
      default: null
    },
    status: {
      type: String,
      enum: ['SUCCESS', 'FAILURE'],
      default: 'SUCCESS'
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    ipAddress: {
      type: String,
      default: null
    },
    userAgent: {
      type: String,
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

// Index: Reverse-chronological audit feed in Super Admin panel.
auditLogSchema.index({ createdAt: -1 });

// Compound Index: Per-actor activity investigation.
auditLogSchema.index({ actorId: 1, createdAt: -1 });

// Compound Index: Audit trail for a specific resource (e.g., Booking or Payment dispute).
auditLogSchema.index({ resourceType: 1, resourceId: 1, createdAt: -1 });

// Compound Index: Filtering logs by action type (e.g., REFUND_TRIGGERED, ROLE_CHANGED).
auditLogSchema.index({ action: 1, createdAt: -1 });

const AuditLog = mongoose.model('AuditLog', auditLogSchema);

module.exports = { AuditLog };
