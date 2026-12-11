const mongoose = require('mongoose');

const BOOKING_STATUS = Object.freeze({
  PENDING: 'PENDING',
  CONFIRMED: 'CONFIRMED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
  PAYMENT_FAILED: 'PAYMENT_FAILED'
});

const seatSnapshotSchema = new mongoose.Schema(
  {
    seatId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Seat',
      required: true
    },
    seatNumber: { type: String, required: true },
    section: { type: String, required: true },
    row: { type: String, required: true },
    category: { type: String, required: true },
    price: { type: Number, required: true, min: 0 }
  },
  { _id: false }
);

const bookingSchema = new mongoose.Schema(
  {
    bookingReference: {
      type: String,
      required: true,
      unique: true,
      trim: true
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
    seatIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'Seat',
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'At least one seat is required for a booking'
      }
    },
    seatSnapshot: {
      type: [seatSnapshotSchema],
      default: []
    },
    subtotalAmount: {
      type: Number,
      required: true,
      min: 0
    },
    serviceFee: {
      type: Number,
      required: true,
      min: 0,
      default: 0
    },
    totalAmount: {
      type: Number,
      required: true,
      min: 0
    },
    currency: {
      type: String,
      default: 'INR',
      uppercase: true
    },
    status: {
      type: String,
      enum: Object.values(BOOKING_STATUS),
      default: BOOKING_STATUS.PENDING,
      required: true
    },
    holdToken: {
      type: String,
      required: true
    },
    holdExpiresAt: {
      type: Date,
      required: true
    },
    confirmedAt: {
      type: Date,
      default: null
    },
    cancelledAt: {
      type: Date,
      default: null
    },
    cancellationReason: {
      type: String,
      default: null
    },
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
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

// Compound Index: Customer booking history sorted newest-first without in-memory sorting.
bookingSchema.index({ userId: 1, createdAt: -1 });

// Compound Index: Scheduled expiration worker scans PENDING bookings whose holdExpiresAt <= now.
bookingSchema.index({ status: 1, holdExpiresAt: 1 });

// Compound Index: Admin concert booking reports and revenue aggregations.
bookingSchema.index({ concertId: 1, status: 1, createdAt: -1 });

// Unique Partial Index: Prevents duplicate bookings if client retries with the same string idempotencyKey,
// while safely ignoring bookings that omit idempotencyKey or set it to null.
bookingSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

const Booking = mongoose.model('Booking', bookingSchema);

module.exports = { Booking, BOOKING_STATUS };
