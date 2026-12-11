const { Booking } = require('../models/Booking');
const { Ticket } = require('../models/Ticket');
const { Concert } = require('../models/Concert');
const { User } = require('../models/User');
const {
  holdSeats,
  releaseHold,
  cancelConfirmedBooking
} = require('../services/bookingService');
const { generateBookingTicketsPdf } = require('../services/ticketService');
const { releaseBookingIfExpired } = require('../services/expirationService');
const { ForbiddenError, NotFoundError, BadRequestError } = require('../utils/errors');

async function createHold(req, res, next) {
  try {
    const { concertId, seatIds } = req.body;
    const idempotencyKey = req.headers['idempotency-key'] || req.body.idempotencyKey || null;

    const result = await holdSeats({
      userId: req.user._id,
      concertId,
      seatIds,
      idempotencyKey,
      req,
      actor: req.user
    });

    res.status(201).json({
      success: true,
      data: result
    });
  } catch (err) {
    next(err);
  }
}

async function releaseBookingHold(req, res, next) {
  try {
    const booking = await releaseHold({
      userId: req.user._id,
      bookingId: req.params.id,
      req,
      actor: req.user
    });

    res.json({
      success: true,
      data: { booking }
    });
  } catch (err) {
    next(err);
  }
}

async function getMyBookings(req, res, next) {
  try {
    // Lazily expire any stale pending bookings belonging to this user first
    const pendingStale = await Booking.find({
      userId: req.user._id,
      status: 'PENDING',
      holdExpiresAt: { $lte: new Date() }
    })
      .select('_id')
      .lean();

    for (const b of pendingStale) {
      await releaseBookingIfExpired(b._id);
    }

    const bookings = await Booking.find({ userId: req.user._id })
      .populate('concertId', 'title artist venue city eventDate bannerUrl status')
      .populate('paymentId', 'status razorpayOrderId razorpayPaymentId refundId refundedAt')
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      success: true,
      data: { bookings }
    });
  } catch (err) {
    next(err);
  }
}

async function getBookingById(req, res, next) {
  try {
    await releaseBookingIfExpired(req.params.id);

    const booking = await Booking.findById(req.params.id)
      .populate('concertId', 'title artist venue city eventDate bannerUrl status')
      .populate('paymentId')
      .lean();

    if (!booking) {
      throw new NotFoundError('Booking not found');
    }

    const isAdmin = req.user.role === 'ADMIN' || req.user.role === 'SUPER_ADMIN';
    if (!isAdmin && String(booking.userId) !== String(req.user._id)) {
      throw new ForbiddenError('You are not authorized to view this booking');
    }

    const tickets = await Ticket.find({ bookingId: booking._id }).lean();

    res.json({
      success: true,
      data: { booking, tickets }
    });
  } catch (err) {
    next(err);
  }
}

async function cancelBooking(req, res, next) {
  try {
    const isAdmin = req.user.role === 'ADMIN' || req.user.role === 'SUPER_ADMIN';
    const booking = await cancelConfirmedBooking({
      userId: req.user._id,
      bookingId: req.params.id,
      reason: req.body?.reason || 'Cancelled by customer',
      isAdminOverride: isAdmin,
      req,
      actor: req.user
    });

    res.json({
      success: true,
      data: { booking }
    });
  } catch (err) {
    next(err);
  }
}

async function getBookingTickets(req, res, next) {
  try {
    const booking = await Booking.findById(req.params.id).lean();
    if (!booking) {
      throw new NotFoundError('Booking not found');
    }
    const isAdmin = req.user.role === 'ADMIN' || req.user.role === 'SUPER_ADMIN';
    if (!isAdmin && String(booking.userId) !== String(req.user._id)) {
      throw new ForbiddenError('Unauthorized');
    }

    const tickets = await Ticket.find({ bookingId: booking._id }).lean();
    res.json({
      success: true,
      data: { booking, tickets }
    });
  } catch (err) {
    next(err);
  }
}

async function downloadBookingTicketsPdf(req, res, next) {
  try {
    const booking = await Booking.findById(req.params.id).lean();
    if (!booking) {
      throw new NotFoundError('Booking not found');
    }
    const isAdmin = req.user.role === 'ADMIN' || req.user.role === 'SUPER_ADMIN';
    if (!isAdmin && String(booking.userId) !== String(req.user._id)) {
      throw new ForbiddenError('Unauthorized');
    }
    if (booking.status !== 'CONFIRMED') {
      throw new BadRequestError('Tickets can only be downloaded for CONFIRMED bookings');
    }

    const [concert, user, tickets] = await Promise.all([
      Concert.findById(booking.concertId).lean(),
      User.findById(booking.userId).lean(),
      Ticket.find({ bookingId: booking._id }).lean()
    ]);

    const pdfBuffer = await generateBookingTicketsPdf({ booking, concert, user, tickets });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="SonicPass-${booking.bookingReference}.pdf"`
    );
    res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createHold,
  releaseBookingHold,
  getMyBookings,
  getBookingById,
  cancelBooking,
  getBookingTickets,
  downloadBookingTicketsPdf
};
