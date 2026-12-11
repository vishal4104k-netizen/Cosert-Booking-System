const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const { Concert, CONCERT_STATUS } = require('../models/Concert');
const { Seat, SEAT_STATUS } = require('../models/Seat');
const { Booking, BOOKING_STATUS } = require('../models/Booking');
const { Payment, PAYMENT_STATUS } = require('../models/Payment');
const { Ticket, TICKET_STATUS } = require('../models/Ticket');
const { runInTransaction } = require('../config/db');
const { acquireSeatLocks, releaseSeatLocks } = require('./redisLockService');
const { releaseExpiredForConcert } = require('./expirationService');
const { getPlatformSettings } = require('./settingsService');
const { cacheDelPattern } = require('./cacheService');
const { emitSeatUpdates } = require('./socketService');
const { scheduleHoldExpiration } = require('../queues/bookingQueue');
const { recordAudit } = require('./auditService');
const {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError
} = require('../utils/errors');

function generateBookingReference() {
  const short = uuidv4().split('-')[0].toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `BK-${ts}-${short}`;
}

/**
 * Atomically holds one or more seats for a user for 5 minutes (configurable via PlatformSettings).
 * Defense-in-depth:
 *  1. Lazy expiration check releases any stale HELD seats first.
 *  2. Redis Lua script acquires all-or-nothing temporary locks with unique holdToken.
 *  3. MongoDB ACID transaction executes conditional findOneAndUpdate per seat (sorted order prevents deadlocks).
 *  4. BullMQ schedules exact hold expiration job + Socket.IO broadcasts real-time HELD status.
 */
async function holdSeats({ userId, concertId, seatIds, idempotencyKey = null, req = null, actor = null }) {
  if (!Array.isArray(seatIds) || seatIds.length === 0) {
    throw new BadRequestError('Please select at least one seat');
  }

  const uniqueSeatIds = [...new Set(seatIds.map(String))];
  // Deterministic sorted order prevents MongoDB document-lock deadlocks across concurrent requests
  uniqueSeatIds.sort();

  for (const id of uniqueSeatIds) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new BadRequestError(`Invalid seat ID: ${id}`);
    }
  }

  const settings = await getPlatformSettings();
  if (settings.maintenanceMode) {
    throw new BadRequestError('Booking is temporarily paused for platform maintenance');
  }

  if (uniqueSeatIds.length > settings.maxSeatsPerBooking) {
    throw new BadRequestError(`You can select at most ${settings.maxSeatsPerBooking} seats per booking`);
  }

  // Idempotency replay check
  if (idempotencyKey) {
    const existing = await Booking.findOne({
      userId,
      idempotencyKey,
      status: BOOKING_STATUS.PENDING,
      holdExpiresAt: { $gt: new Date() }
    }).lean();
    if (existing) {
      return { booking: existing, idempotentReplay: true };
    }
  }

  const concert = await Concert.findById(concertId).lean();
  if (!concert) {
    throw new NotFoundError('Concert not found');
  }
  if (concert.status !== CONCERT_STATUS.PUBLISHED) {
    throw new BadRequestError(`Concert is currently ${concert.status} and not open for booking`);
  }
  if (new Date(concert.bookingOpenAt) > new Date()) {
    throw new BadRequestError('Ticket sales for this concert have not opened yet');
  }

  // Lazy expiration check before acquiring locks
  await releaseExpiredForConcert(concertId, uniqueSeatIds);

  const holdToken = uuidv4();
  const holdDurationMs = settings.seatHoldDurationSeconds * 1000;
  const holdExpiresAt = new Date(Date.now() + holdDurationMs);

  // Layer 1: Atomic Redis lock across all requested seats
  const lockResult = await acquireSeatLocks({
    concertId: String(concertId),
    seatIds: uniqueSeatIds,
    userId: String(userId),
    holdToken,
    ttlMs: holdDurationMs
  });

  if (!lockResult.acquired) {
    throw new ConflictError('One or more selected seats are currently held by another user');
  }

  const preBookingId = new mongoose.Types.ObjectId();
  let createdBooking = null;
  let heldSeats = [];

  try {
    // Layer 2: Authoritative MongoDB ACID transaction with conditional updates
    await runInTransaction(async (session) => {
      const now = new Date();
      const lockedDocs = [];

      for (const seatId of uniqueSeatIds) {
        const updatedSeat = await Seat.findOneAndUpdate(
          {
            _id: seatId,
            concertId,
            $or: [
              { status: SEAT_STATUS.AVAILABLE },
              { status: SEAT_STATUS.HELD, holdExpiresAt: { $lte: now } }
            ]
          },
          {
            $set: {
              status: SEAT_STATUS.HELD,
              heldBy: userId,
              holdToken,
              holdExpiresAt,
              bookingId: preBookingId
            }
          },
          { new: true, session }
        );

        if (!updatedSeat) {
          throw new ConflictError('One or more selected seats are already held or booked');
        }
        lockedDocs.push(updatedSeat);
      }

      const subtotalAmount = lockedDocs.reduce((sum, s) => sum + s.price, 0);
      const serviceFee = Math.round((subtotalAmount * settings.serviceFeePercent) / 100);
      const totalAmount = subtotalAmount + serviceFee;

      const seatSnapshot = lockedDocs.map((s) => ({
        seatId: s._id,
        seatNumber: s.seatNumber,
        section: s.section,
        row: s.row,
        category: s.category,
        price: s.price
      }));

      const [bookingDoc] = await Booking.create(
        [
          {
            _id: preBookingId,
            bookingReference: generateBookingReference(),
            userId,
            concertId,
            seatIds: lockedDocs.map((s) => s._id),
            seatSnapshot,
            subtotalAmount,
            serviceFee,
            totalAmount,
            currency: 'INR',
            status: BOOKING_STATUS.PENDING,
            holdToken,
            holdExpiresAt,
            idempotencyKey: idempotencyKey || undefined
          }
        ],
        { session }
      );

      createdBooking = bookingDoc.toObject();
      heldSeats = lockedDocs.map((s) => s.toObject());
    });
  } catch (err) {
    // Rollback Redis locks ONLY for our exact holdToken
    await releaseSeatLocks({
      concertId: String(concertId),
      seatIds: uniqueSeatIds,
      userId: String(userId),
      holdToken
    });

    if (err.code === 112 || (err.errorLabels && err.errorLabels.includes('TransientTransactionError'))) {
      throw new ConflictError('Selected seats were just reserved by another user. Please select different seats.');
    }
    throw err;
  }

  await scheduleHoldExpiration(createdBooking._id, holdDurationMs);
  await cacheDelPattern(`concert:${concertId}:availability`);

  emitSeatUpdates(
    concertId,
    heldSeats.map((s) => ({
      seatId: String(s._id),
      status: SEAT_STATUS.HELD,
      holdExpiresAt
    }))
  );

  await recordAudit({
    actor: actor || { _id: userId },
    action: 'SEATS_HELD',
    resourceType: 'Booking',
    resourceId: createdBooking._id,
    metadata: {
      concertId: String(concertId),
      seatIds: uniqueSeatIds,
      holdExpiresAt,
      redisDegraded: lockResult.degraded
    },
    req
  });

  return {
    booking: createdBooking,
    seats: heldSeats,
    holdDurationSeconds: settings.seatHoldDurationSeconds,
    serverTime: new Date().toISOString()
  };
}

/**
 * Releases a PENDING hold explicitly requested by the owning user.
 */
async function releaseHold({ userId, bookingId, req = null, actor = null }) {
  const booking = await Booking.findById(bookingId);
  if (!booking) {
    throw new NotFoundError('Booking not found');
  }
  if (String(booking.userId) !== String(userId)) {
    throw new ForbiddenError('You cannot release another user\'s seat hold');
  }
  if (booking.status !== BOOKING_STATUS.PENDING) {
    throw new BadRequestError(`Cannot release booking with status ${booking.status}`);
  }

  await runInTransaction(async (session) => {
    await Seat.updateMany(
      {
        _id: { $in: booking.seatIds },
        bookingId: booking._id,
        heldBy: userId,
        holdToken: booking.holdToken,
        status: SEAT_STATUS.HELD
      },
      {
        $set: {
          status: SEAT_STATUS.AVAILABLE,
          heldBy: null,
          holdToken: null,
          holdExpiresAt: null,
          bookingId: null
        }
      },
      { session }
    );

    booking.status = BOOKING_STATUS.CANCELLED;
    booking.cancelledAt = new Date();
    booking.cancellationReason = 'Released by customer before payment';
    await booking.save({ session });
  });

  await releaseSeatLocks({
    concertId: String(booking.concertId),
    seatIds: booking.seatIds,
    userId: String(userId),
    holdToken: booking.holdToken
  });

  await cacheDelPattern(`concert:${booking.concertId}:availability`);

  emitSeatUpdates(
    booking.concertId,
    booking.seatIds.map((id) => ({
      seatId: String(id),
      status: SEAT_STATUS.AVAILABLE,
      holdExpiresAt: null
    }))
  );

  await recordAudit({
    actor: actor || { _id: userId },
    action: 'BOOKING_HOLD_RELEASED',
    resourceType: 'Booking',
    resourceId: booking._id,
    metadata: { concertId: String(booking.concertId) },
    req
  });

  return booking.toObject();
}

/**
 * Cancels a CONFIRMED booking subject to cancellation cutoff rules, releasing seats & marking refund.
 */
async function cancelConfirmedBooking({ userId, bookingId, reason = 'Customer requested cancellation', isAdminOverride = false, req = null, actor = null }) {
  const booking = await Booking.findById(bookingId);
  if (!booking) {
    throw new NotFoundError('Booking not found');
  }
  if (!isAdminOverride && String(booking.userId) !== String(userId)) {
    throw new ForbiddenError('You can only cancel your own bookings');
  }
  if (booking.status !== BOOKING_STATUS.CONFIRMED) {
    throw new BadRequestError(`Only CONFIRMED bookings can be cancelled (current status: ${booking.status})`);
  }

  const concert = await Concert.findById(booking.concertId);
  if (!concert) {
    throw new NotFoundError('Associated concert not found');
  }

  const settings = await getPlatformSettings();
  const hoursUntilEvent = (new Date(concert.eventDate).getTime() - Date.now()) / (1000 * 60 * 60);
  if (!isAdminOverride && hoursUntilEvent < settings.cancellationCutoffHours) {
    throw new BadRequestError(
      `Cancellations are only permitted at least ${settings.cancellationCutoffHours} hours before the concert`
    );
  }

  const now = new Date();
  const refundId = `rfnd_${uuidv4().replace(/-/g, '').slice(0, 14)}`;

  await runInTransaction(async (session) => {
    const freshBooking = await Booking.findOneAndUpdate(
      { _id: booking._id, status: BOOKING_STATUS.CONFIRMED },
      {
        $set: {
          status: BOOKING_STATUS.CANCELLED,
          cancelledAt: now,
          cancellationReason: reason
        }
      },
      { new: true, session }
    );

    if (!freshBooking) {
      throw new ConflictError('Booking was already cancelled or modified');
    }

    await Seat.updateMany(
      { _id: { $in: booking.seatIds }, bookingId: booking._id, status: SEAT_STATUS.BOOKED },
      {
        $set: {
          status: SEAT_STATUS.AVAILABLE,
          heldBy: null,
          holdToken: null,
          holdExpiresAt: null,
          bookingId: null
        }
      },
      { session }
    );

    await Ticket.updateMany(
      { bookingId: booking._id, status: TICKET_STATUS.VALID },
      { $set: { status: TICKET_STATUS.CANCELLED } },
      { session }
    );

    if (booking.paymentId) {
      await Payment.updateOne(
        { _id: booking.paymentId, status: PAYMENT_STATUS.SUCCESS },
        {
          $set: {
            status: PAYMENT_STATUS.REFUNDED,
            refundId,
            refundedAt: now
          }
        },
        { session }
      );
    }

    await Concert.updateOne(
      { _id: booking.concertId },
      { $inc: { bookedSeatsCount: -booking.seatIds.length } },
      { session }
    );
  });

  // Flip SOLDOUT back to PUBLISHED if seats reopened
  await Concert.updateOne(
    { _id: booking.concertId, status: CONCERT_STATUS.SOLDOUT },
    { $set: { status: CONCERT_STATUS.PUBLISHED } }
  );

  await cacheDelPattern(`concert:${booking.concertId}:availability`);

  emitSeatUpdates(
    booking.concertId,
    booking.seatIds.map((id) => ({
      seatId: String(id),
      status: SEAT_STATUS.AVAILABLE,
      holdExpiresAt: null
    }))
  );

  await recordAudit({
    actor: actor || { _id: userId },
    action: 'BOOKING_CANCELLED_AND_REFUNDED',
    resourceType: 'Booking',
    resourceId: booking._id,
    metadata: {
      bookingReference: booking.bookingReference,
      refundId,
      reason,
      seatsReleased: booking.seatIds.length
    },
    req
  });

  return Booking.findById(booking._id).lean();
}

module.exports = {
  holdSeats,
  releaseHold,
  cancelConfirmedBooking
};
