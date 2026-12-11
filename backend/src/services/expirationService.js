const { Seat, SEAT_STATUS } = require('../models/Seat');
const { Booking, BOOKING_STATUS } = require('../models/Booking');
const { releaseSeatLocks } = require('./redisLockService');
const { cacheDelPattern } = require('./cacheService');
const { emitSeatUpdates } = require('./socketService');
const { recordAudit } = require('./auditService');

/**
 * Releases expired seat holds for a single booking (invoked by BullMQ delayed job)
 * or sweeps all expired holds across the database (invoked periodically and lazily).
 */
async function releaseBookingIfExpired(bookingId) {
  const now = new Date();
  const booking = await Booking.findOne({
    _id: bookingId,
    status: BOOKING_STATUS.PENDING,
    holdExpiresAt: { $lte: now }
  });

  if (!booking) {
    return { released: false, reason: 'NOT_EXPIRED_OR_ALREADY_PROCESSED' };
  }

  // Conditionally update only seats still held by this booking and expired
  const seatUpdateResult = await Seat.updateMany(
    {
      _id: { $in: booking.seatIds },
      bookingId: booking._id,
      status: SEAT_STATUS.HELD,
      holdExpiresAt: { $lte: now }
    },
    {
      $set: {
        status: SEAT_STATUS.AVAILABLE,
        heldBy: null,
        holdToken: null,
        holdExpiresAt: null,
        bookingId: null
      }
    }
  );

  await Booking.updateOne(
    { _id: booking._id, status: BOOKING_STATUS.PENDING },
    { $set: { status: BOOKING_STATUS.EXPIRED } }
  );

  // Release Redis locks ONLY if the token still matches this expired booking
  await releaseSeatLocks({
    concertId: booking.concertId.toString(),
    seatIds: booking.seatIds,
    userId: booking.userId.toString(),
    holdToken: booking.holdToken
  });

  await cacheDelPattern(`concert:${booking.concertId}:availability`);

  if (seatUpdateResult.modifiedCount > 0) {
    emitSeatUpdates(
      booking.concertId,
      booking.seatIds.map((id) => ({
        seatId: String(id),
        status: SEAT_STATUS.AVAILABLE,
        holdExpiresAt: null
      }))
    );
  }

  await recordAudit({
    action: 'BOOKING_HOLD_EXPIRED',
    resourceType: 'Booking',
    resourceId: booking._id,
    metadata: {
      bookingReference: booking.bookingReference,
      concertId: String(booking.concertId),
      releasedSeats: seatUpdateResult.modifiedCount
    }
  });

  return { released: true, releasedSeats: seatUpdateResult.modifiedCount };
}

/**
 * Global sweeper for expired holds & orphan HELD seats.
 * Authoritative fallback if a BullMQ job was delayed, missed, or Redis was restarted.
 */
async function sweepExpiredHolds() {
  const now = new Date();

  const expiredBookings = await Booking.find({
    status: BOOKING_STATUS.PENDING,
    holdExpiresAt: { $lte: now }
  })
    .limit(200)
    .lean();

  let totalReleasedBookings = 0;
  let totalReleasedSeats = 0;

  for (const booking of expiredBookings) {
    const res = await releaseBookingIfExpired(booking._id);
    if (res.released) {
      totalReleasedBookings += 1;
      totalReleasedSeats += res.releasedSeats || 0;
    }
  }

  // Also check any orphan HELD seats whose holdExpiresAt <= now (e.g. partial crash recovery)
  const orphanSeats = await Seat.find({
    status: SEAT_STATUS.HELD,
    holdExpiresAt: { $lte: now }
  })
    .limit(500)
    .lean();

  if (orphanSeats.length > 0) {
    const orphanIds = orphanSeats.map((s) => s._id);
    const res = await Seat.updateMany(
      {
        _id: { $in: orphanIds },
        status: SEAT_STATUS.HELD,
        holdExpiresAt: { $lte: now }
      },
      {
        $set: {
          status: SEAT_STATUS.AVAILABLE,
          heldBy: null,
          holdToken: null,
          holdExpiresAt: null,
          bookingId: null
        }
      }
    );
    totalReleasedSeats += res.modifiedCount;

    // Group by concertId for Socket.IO broadcast & cache invalidation
    const byConcert = new Map();
    for (const s of orphanSeats) {
      const cid = String(s.concertId);
      if (!byConcert.has(cid)) byConcert.set(cid, []);
      byConcert.get(cid).push(s);

      if (s.heldBy && s.holdToken) {
        await releaseSeatLocks({
          concertId: cid,
          seatIds: [s._id],
          userId: String(s.heldBy),
          holdToken: s.holdToken
        });
      }
    }

    for (const [cid, seats] of byConcert.entries()) {
      await cacheDelPattern(`concert:${cid}:availability`);
      emitSeatUpdates(
        cid,
        seats.map((s) => ({
          seatId: String(s._id),
          status: SEAT_STATUS.AVAILABLE,
          holdExpiresAt: null
        }))
      );
    }
  }

  return { totalReleasedBookings, totalReleasedSeats };
}

/**
 * Lazy expiration release scoped to a specific concert or seat list right before reads/holds.
 */
async function releaseExpiredForConcert(concertId, seatIds = null) {
  const now = new Date();
  const filter = {
    concertId,
    status: SEAT_STATUS.HELD,
    holdExpiresAt: { $lte: now }
  };
  if (Array.isArray(seatIds) && seatIds.length > 0) {
    filter._id = { $in: seatIds };
  }

  const expiredSeats = await Seat.find(filter).lean();
  if (expiredSeats.length === 0) return 0;

  const bookingIds = [...new Set(expiredSeats.map((s) => s.bookingId).filter(Boolean).map(String))];
  for (const bid of bookingIds) {
    await releaseBookingIfExpired(bid);
  }

  // Release any remaining seats without a bookingId
  const remainingIds = expiredSeats.filter((s) => !s.bookingId).map((s) => s._id);
  if (remainingIds.length > 0) {
    await Seat.updateMany(
      { _id: { $in: remainingIds }, status: SEAT_STATUS.HELD, holdExpiresAt: { $lte: now } },
      {
        $set: {
          status: SEAT_STATUS.AVAILABLE,
          heldBy: null,
          holdToken: null,
          holdExpiresAt: null,
          bookingId: null
        }
      }
    );
  }

  return expiredSeats.length;
}

module.exports = {
  releaseBookingIfExpired,
  sweepExpiredHolds,
  releaseExpiredForConcert
};
