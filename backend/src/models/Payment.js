const mongoose = require('mongoose');

const PAYMENT_STATUS = Object.freeze({
  CREATED: 'CREATED',
  PENDING: 'PENDING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED'
});

const paymentSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    concertId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Concert',
      required: true
    },
    amount: {
      type: Number,
      required: true,
      min: [0, 'Payment amount cannot be negative']
    },
    currency: {
      type: String,
      default: 'INR',
      uppercase: true
    },
    provider: {
      type: String,
      enum: ['RAZORPAY', 'SIMULATED'],
      default: 'RAZORPAY'
    },
    razorpayOrderId: {
      type: String,
      required: true,
      unique: true
    },
    razorpayPaymentId: {
      type: String
    },
    razorpaySignature: {
      type: String,
      default: null
    },
    status: {
      type: String,
      enum: Object.values(PAYMENT_STATUS),
      default: PAYMENT_STATUS.CREATED,
      required: true
    },
    failureReason: {
      type: String,
      default: null
    },
    refundId: {
      type: String,
      default: null
    },
    refundedAt: {
      type: Date,
      default: null
    },
    idempotencyKey: {
      type: String
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

// Unique Partial Index: Prevents replay or double-settlement of the same Razorpay payment ID.
paymentSchema.index(
  { razorpayPaymentId: 1 },
  { unique: true, partialFilterExpression: { razorpayPaymentId: { $type: 'string' } } }
);

// Compound Index: Fast lookup of payments for a booking by status.
paymentSchema.index({ bookingId: 1, status: 1 });

// Compound Index: Customer payment history & Admin revenue analytics.
paymentSchema.index({ userId: 1, createdAt: -1 });
paymentSchema.index({ status: 1, createdAt: -1 });

// Unique Partial Index: Guarantees idempotent order creation per client retry key.
paymentSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

const Payment = mongoose.model('Payment', paymentSchema);

module.exports = { Payment, PAYMENT_STATUS };
