const crypto = require('crypto');
const Razorpay = require('razorpay');
const { v4: uuidv4 } = require('uuid');
const env = require('../config/env');
const { runInTransaction } = require('../config/db');
const { Concert, CONCERT_STATUS } = require('../models/Concert');
const { Seat, SEAT_STATUS } = require('../models/Seat');
const { Booking, BOOKING_STATUS } = require('../models/Booking');
const { Payment, PAYMENT_STATUS } = require('../models/Payment');
const { Ticket, TICKET_STATUS } = require('../models/Ticket');
const { releaseSeatLocks } = require('./redisLockService');
const { releaseBookingIfExpired } = require('./expirationService');
const { cacheDelPattern } = require('./cacheService');
const { emitSeatUpdates } = require('./socketService');
const { recordAudit } = require('./auditService');
const {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError
} = require('../utils/errors');

let razorpayInstance = null;

function isSimulatedMode() {
  return env.paymentSimulationMode || env.razorpayKeyId.startsWith('rzp_test_demo');
}

function getRazorpayClient() {
  if (isSimulatedMode()) return null;
  if (!razorpayInstance) {
    razorpayInstance = new Razorpay({
      key_id: env.razorpayKeyId,
      key_secret: env.razorpayKeySecret
    });
  }
  return razorpayInstance;
}

function computeRazorpaySignature(orderId, paymentId) {
  return crypto
    .createHmac('sha256', env.razorpayKeySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function verifySignatureConstantTime(orderId, paymentId, signature) {
  if (!orderId || !paymentId || !signature) return false;
  const expected = computeRazorpaySignature(orderId, paymentId);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(String(signature), 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Step 8: Create a Razorpay order (test mode or deterministic local test simulator)
 * while verifying the user's seat hold is still active.
 */
async function createPaymentOrder({ userId, bookingId, idempotencyKey = null, req = null, actor = null }) {
  const booking = await Booking.findById(bookingId);
  if (!booking) {
    throw new NotFoundError('Booking not found');
  }
  if (String(booking.userId) !== String(userId)) {
    throw new ForbiddenError('You are not authorized to pay for this booking');
  }
  if (booking.status === BOOKING_STATUS.CONFIRMED) {
    throw new ConflictError('Booking is already confirmed');
  }
  if (booking.status !== BOOKING_STATUS.PENDING) {
    throw new BadRequestError(`Booking is ${booking.status} and cannot accept payment`);
  }
  if (new Date(booking.holdExpiresAt) <= new Date()) {
    await releaseBookingIfExpired(booking._id);
    throw new ConflictError('Your 5-minute seat hold has expired. Please select seats again.');
  }

  // Idempotent reuse of an existing CREATED payment order for this booking
  const existingOrder = await Payment.findOne({
    bookingId: booking._id,
    status: { $in: [PAYMENT_STATUS.CREATED, PAYMENT_STATUS.PENDING] }
  }).lean();

  if (existingOrder) {
    return {
      payment: existingOrder,
      razorpayOrder: {
        id: existingOrder.razorpayOrderId,
        amount: Math.round(existingOrder.amount * 100),
        currency: existingOrder.currency,
        keyId: env.razorpayKeyId,
        simulated: existingOrder.provider === 'SIMULATED'
      }
    };
  }

  const amountPaise = Math.round(booking.totalAmount * 100);
  let orderId;
  let provider = 'RAZORPAY';

  if (isSimulatedMode()) {
    orderId = `order_sim_${uuidv4().replace(/-/g, '').slice(0, 14)}`;
    provider = 'SIMULATED';
  } else {
    const client = getRazorpayClient();
    const rzpOrder = await client.orders.create({
      amount: amountPaise,
      currency: booking.currency || 'INR',
      receipt: booking.bookingReference,
      notes: {
        bookingId: String(booking._id),
        concertId: String(booking.concertId),
        userId: String(userId)
      }
    });
    orderId = rzpOrder.id;
  }

  const payment = await Payment.create({
    bookingId: booking._id,
    userId,
    concertId: booking.concertId,
    amount: booking.totalAmount,
    currency: booking.currency || 'INR',
    provider,
    razorpayOrderId: orderId,
    status: PAYMENT_STATUS.CREATED,
    idempotencyKey: idempotencyKey || undefined
  });

  booking.paymentId = payment._id;
  await booking.save();

  await recordAudit({
    actor: actor || { _id: userId },
    action: 'PAYMENT_ORDER_CREATED',
    resourceType: 'Payment',
    resourceId: payment._id,
    metadata: {
      bookingId: String(booking._id),
      razorpayOrderId: orderId,
      amount: booking.totalAmount,
      provider
    },
    req
  });

  return {
    payment: payment.toObject(),
    razorpayOrder: {
      id: orderId,
      amount: amountPaise,
      currency: booking.currency || 'INR',
      keyId: env.razorpayKeyId,
      simulated: provider === 'SIMULATED'
    }
  };
}

/**
 * Step 10 & 11: Verify payment signature and confirm booking inside an ACID MongoDB transaction.
 * Guarantees:
 * - Seats must still be HELD by this user with matching holdToken and holdExpiresAt > now.
 * - If hold expired or seats were lost, initiates automatic refund so user NEVER pays for seats they don't get.
 */
async function verifyAndConfirmPayment({
  userId,
  bookingId,
  razorpayOrderId,
  razorpayPaymentId,
  razorpaySignature,
  simulateFailure = false,
  req = null,
  actor = null
}) {
  const payment = await Payment.findOne({ razorpayOrderId });
  if (!payment) {
    throw new NotFoundError('Payment order not found');
  }
  if (String(payment.userId) !== String(userId)) {
    throw new ForbiddenError('Unauthorized payment verification attempt');
  }
  if (bookingId && String(payment.bookingId) !== String(bookingId)) {
    throw new BadRequestError('Payment order does not match booking');
  }

  // Idempotent return if already confirmed
  if (payment.status === PAYMENT_STATUS.SUCCESS) {
    const existingBooking = await Booking.findById(payment.bookingId).lean();
    if (existingBooking && existingBooking.status === BOOKING_STATUS.CONFIRMED) {
      const existingTickets = await Ticket.find({ bookingId: existingBooking._id }).lean();
      return {
        booking: existingBooking,
        payment: payment.toObject(),
        tickets: existingTickets,
        idempotentReplay: true
      };
    }
  }

  if (simulateFailure) {
    await handleFailedPayment(payment, 'Payment declined by gateway / customer', req, actor);
    throw new BadRequestError('Payment failed. Selected seats have been released.');
  }

  const signatureValid = verifySignatureConstantTime(
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature
  );

  if (!signatureValid) {
    await handleFailedPayment(payment, 'Invalid Razorpay payment signature', req, actor);
    throw new BadRequestError('Invalid payment signature verification');
  }

  let confirmedBooking = null;
  let generatedTickets = [];
  let concertIdStr = String(payment.concertId);
  let holdLostReason = null;

  try {
    await runInTransaction(async (session) => {
      const now = new Date();
      const booking = await Booking.findById(payment.bookingId).session(session);
      if (!booking) {
        holdLostReason = 'Booking record missing';
        throw new ConflictError(holdLostReason);
      }

      if (booking.status !== BOOKING_STATUS.PENDING || new Date(booking.holdExpiresAt) <= now) {
        holdLostReason = 'Seat hold expired before payment confirmation';
        throw new ConflictError(holdLostReason);
      }

      // Authoritative conditional update ensuring hold ownership and unexpired hold
      const seatResult = await Seat.updateMany(
        {
          _id: { $in: booking.seatIds },
          concertId: booking.concertId,
          status: SEAT_STATUS.HELD,
          heldBy: userId,
          holdToken: booking.holdToken,
          bookingId: booking._id,
          holdExpiresAt: { $gt: now }
        },
        {
          $set: {
            status: SEAT_STATUS.BOOKED,
            holdExpiresAt: null
          }
        },
        { session }
      );

      if (seatResult.modifiedCount !== booking.seatIds.length) {
        holdLostReason = 'One or more seats lost their hold before confirmation';
        throw new ConflictError(holdLostReason);
      }

      const seats = await Seat.find({ _id: { $in: booking.seatIds } }).session(session).lean();

      booking.status = BOOKING_STATUS.CONFIRMED;
      booking.confirmedAt = now;
      booking.paymentId = payment._id;
      await booking.save({ session });

      await Payment.updateOne(
        { _id: payment._id },
        {
          $set: {
            status: PAYMENT_STATUS.SUCCESS,
            razorpayPaymentId,
            razorpaySignature
          }
        },
        { session }
      );

      const ticketPayloads = seats.map((seat) => {
        const ticketCode = `TKT-${uuidv4().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
        const qrPayload = JSON.stringify({
          ticketCode,
          bookingReference: booking.bookingReference,
          concertId: String(booking.concertId),
          seatNumber: seat.seatNumber,
          category: seat.category
        });
        return {
          ticketCode,
          bookingId: booking._id,
          concertId: booking.concertId,
          seatId: seat._id,
          userId: booking.userId,
          seatNumber: seat.seatNumber,
          section: seat.section,
          row: seat.row,
          category: seat.category,
          price: seat.price,
          qrPayload,
          status: TICKET_STATUS.VALID
        };
      });

      const createdTickets = await Ticket.insertMany(ticketPayloads, { session });
      generatedTickets = createdTickets.map((t) => t.toObject());

      await Concert.updateOne(
        { _id: booking.concertId },
        { $inc: { bookedSeatsCount: seats.length } },
        { session }
      );

      confirmedBooking = booking.toObject();
    });
  } catch (err) {
    if (holdLostReason) {
      // Crucial invariant: Nobody pays for a seat they do not receive -> auto-refund!
      const refundId = `rfnd_auto_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      await Payment.updateOne(
        { _id: payment._id },
        {
          $set: {
            status: PAYMENT_STATUS.REFUNDED,
            razorpayPaymentId,
            razorpaySignature,
            refundId,
            refundedAt: new Date(),
            failureReason: `${holdLostReason}. Automatic refund issued.`
          }
        }
      );

      await releaseBookingIfExpired(payment.bookingId);

      await recordAudit({
        actor: actor || { _id: userId },
        action: 'PAYMENT_AUTO_REFUNDED_HOLD_EXPIRED',
        resourceType: 'Payment',
        resourceId: payment._id,
        status: 'FAILURE',
        metadata: {
          bookingId: String(payment.bookingId),
          refundId,
          reason: holdLostReason
        },
        req
      });

      throw new ConflictError(
        `${holdLostReason}. Automatic refund (${refundId}) has been initiated.`
      );
    }
    throw err;
  }

  // Release temporary Redis locks cleanly (seats are now permanently BOOKED in MongoDB)
  await releaseSeatLocks({
    concertId: concertIdStr,
    seatIds: confirmedBooking.seatIds,
    userId: String(userId),
    holdToken: confirmedBooking.holdToken
  });

  // Check if concert is now sold out
  const updatedConcert = await Concert.findById(confirmedBooking.concertId).lean();
  if (updatedConcert && updatedConcert.totalSeats > 0 && updatedConcert.bookedSeatsCount >= updatedConcert.totalSeats) {
    await Concert.updateOne(
      { _id: updatedConcert._id, status: CONCERT_STATUS.PUBLISHED },
      { $set: { status: CONCERT_STATUS.SOLDOUT } }
    );
  }

  await cacheDelPattern(`concert:${concertIdStr}:availability`);

  emitSeatUpdates(
    concertIdStr,
    confirmedBooking.seatIds.map((id) => ({
      seatId: String(id),
      status: SEAT_STATUS.BOOKED,
      holdExpiresAt: null
    }))
  );

  await recordAudit({
    actor: actor || { _id: userId },
    action: 'BOOKING_CONFIRMED',
    resourceType: 'Booking',
    resourceId: confirmedBooking._id,
    metadata: {
      bookingReference: confirmedBooking.bookingReference,
      razorpayPaymentId,
      ticketCount: generatedTickets.length,
      totalAmount: confirmedBooking.totalAmount
    },
    req
  });

  const finalPayment = await Payment.findById(payment._id).lean();
  return {
    booking: confirmedBooking,
    payment: finalPayment,
    tickets: generatedTickets
  };
}

async function handleFailedPayment(payment, reason, req, actor) {
  await Payment.updateOne(
    { _id: payment._id },
    { $set: { status: PAYMENT_STATUS.FAILED, failureReason: reason } }
  );

  const booking = await Booking.findById(payment.bookingId);
  if (booking && booking.status === BOOKING_STATUS.PENDING) {
    await Seat.updateMany(
      {
        _id: { $in: booking.seatIds },
        bookingId: booking._id,
        status: SEAT_STATUS.HELD,
        holdToken: booking.holdToken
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

    booking.status = BOOKING_STATUS.PAYMENT_FAILED;
    await booking.save();

    await releaseSeatLocks({
      concertId: String(booking.concertId),
      seatIds: booking.seatIds,
      userId: String(booking.userId),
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
  }

  await recordAudit({
    actor: actor || { _id: payment.userId },
    action: 'PAYMENT_FAILED',
    resourceType: 'Payment',
    resourceId: payment._id,
    status: 'FAILURE',
    metadata: { reason, bookingId: String(payment.bookingId) },
    req
  });
}

module.exports = {
  createPaymentOrder,
  verifyAndConfirmPayment,
  computeRazorpaySignature,
  verifySignatureConstantTime,
  isSimulatedMode
};
