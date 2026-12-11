const mongoose = require('mongoose');

const SEAT_STATUS = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  HELD: 'HELD',
  BOOKED: 'BOOKED'
});

const SEAT_CATEGORIES = Object.freeze(['VIP', 'PLATINUM', 'GOLD', 'SILVER', 'GENERAL']);

const seatSchema = new mongoose.Schema(
  {
    concertId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Concert',
      required: true
    },
    seatNumber: {
      type: String,
      required: true,
      trim: true
    },
    section: {
      type: String,
      required: true,
      trim: true
    },
    row: {
      type: String,
      required: true,
      trim: true
    },
    column: {
      type: Number,
      required: true,
      min: 1
    },
    category: {
      type: String,
      enum: SEAT_CATEGORIES,
      required: true
    },
    price: {
      type: Number,
      required: true,
      min: [0, 'Seat price cannot be negative']
    },
    status: {
      type: String,
      enum: Object.values(SEAT_STATUS),
      default: SEAT_STATUS.AVAILABLE,
      required: true
    },
    heldBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    holdToken: {
      type: String,
      default: null
    },
    holdExpiresAt: {
      type: Date,
      default: null
    },
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

// Unique Index: Guarantees no duplicate seatNumber can ever exist within the same concert.
seatSchema.index({ concertId: 1, seatNumber: 1 }, { unique: true });

// Compound Index: Powers fast category-filtered availability counts & seat queries across 50,000+ seats.
seatSchema.index({ concertId: 1, status: 1, category: 1 });

// Compound Index: Powers paginated/section-scoped seat map rendering (section -> row -> column order).
seatSchema.index({ concertId: 1, section: 1, row: 1, column: 1 });

// Compound Index: Enables the scheduled expiration sweeper to find expired HELD seats in O(log N + K)
// instead of performing a full collection scan. (We do NOT use a TTL index because TTL deletes documents
// and runs asynchronously every ~60s; seats must be reset to AVAILABLE, not deleted.)
seatSchema.index({ status: 1, holdExpiresAt: 1 });

// Sparse Index: Speeds up booking confirmation, cancellation, and expiry operations by bookingId.
seatSchema.index({ bookingId: 1 }, { sparse: true });

// Sparse Compound Index: Speeds up looking up a user's currently held seats in a concert.
seatSchema.index({ heldBy: 1, concertId: 1, status: 1 }, { sparse: true });

const Seat = mongoose.model('Seat', seatSchema);

module.exports = { Seat, SEAT_STATUS, SEAT_CATEGORIES };
