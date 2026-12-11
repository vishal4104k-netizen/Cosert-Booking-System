const mongoose = require('mongoose');

const TICKET_STATUS = Object.freeze({
  VALID: 'VALID',
  CANCELLED: 'CANCELLED',
  USED: 'USED'
});

const ticketSchema = new mongoose.Schema(
  {
    ticketCode: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true
    },
    concertId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Concert',
      required: true
    },
    seatId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Seat',
      required: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    seatNumber: {
      type: String,
      required: true
    },
    section: {
      type: String,
      required: true
    },
    row: {
      type: String,
      required: true
    },
    category: {
      type: String,
      required: true
    },
    price: {
      type: Number,
      required: true,
      min: 0
    },
    qrPayload: {
      type: String,
      required: true
    },
    status: {
      type: String,
      enum: Object.values(TICKET_STATUS),
      default: TICKET_STATUS.VALID,
      required: true
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

// Unique Compound Index: Prevents duplicate ticket issuance for the same seat inside a booking.
ticketSchema.index({ bookingId: 1, seatId: 1 }, { unique: true });

// Partial Unique Index: Ironclad database-level guarantee that a seat can NEVER have more than one
// VALID ticket at the same time (if cancelled, a new VALID ticket can later be issued if re-booked).
ticketSchema.index(
  { seatId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: TICKET_STATUS.VALID }
  }
);

// Compound Indexes: Fast ticket lookup for user downloads and concert gate validation.
ticketSchema.index({ userId: 1, createdAt: -1 });
ticketSchema.index({ concertId: 1, status: 1 });

const Ticket = mongoose.model('Ticket', ticketSchema);

module.exports = { Ticket, TICKET_STATUS };
