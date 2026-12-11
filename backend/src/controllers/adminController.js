const { Booking, BOOKING_STATUS } = require('../models/Booking');
const { Concert } = require('../models/Concert');
const { User, ROLES } = require('../models/User');
const { Payment, PAYMENT_STATUS } = require('../models/Payment');
const { Seat, SEAT_STATUS } = require('../models/Seat');
const { recordAudit } = require('../services/auditService');
const { ForbiddenError, NotFoundError } = require('../utils/errors');

async function getAllBookings(req, res, next) {
  try {
    const { concertId, status, page = 1, limit = 25 } = req.query;
    const query = {};
    if (concertId) query.concertId = concertId;
    if (status) query.status = status;

    const safeLimit = Math.min(Number(limit) || 25, 100);
    const skip = (Math.max(Number(page) || 1, 1) - 1) * safeLimit;

    const [bookings, total] = await Promise.all([
      Booking.find(query)
        .populate('userId', 'name email role')
        .populate('concertId', 'title artist venue city eventDate')
        .populate('paymentId', 'status razorpayOrderId razorpayPaymentId refundId')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .lean(),
      Booking.countDocuments(query)
    ]);

    res.json({
      success: true,
      data: {
        bookings,
        pagination: {
          page: Number(page),
          limit: safeLimit,
          total,
          totalPages: Math.ceil(total / safeLimit)
        }
      }
    });
  } catch (err) {
    next(err);
  }
}

async function listUsers(req, res, next) {
  try {
    const { role, search, page = 1, limit = 30 } = req.query;
    const query = {};

    // Regular Admins manage customers; Super Admins can see all roles
    if (req.user.role !== ROLES.SUPER_ADMIN) {
      query.role = ROLES.CUSTOMER;
    } else if (role) {
      query.role = role;
    }

    if (search) {
      const rx = new RegExp(search.trim(), 'i');
      query.$or = [{ name: rx }, { email: rx }];
    }

    const safeLimit = Math.min(Number(limit) || 30, 100);
    const skip = (Math.max(Number(page) || 1, 1) - 1) * safeLimit;

    const [users, total] = await Promise.all([
      User.find(query).select('-passwordHash').sort({ createdAt: -1 }).skip(skip).limit(safeLimit).lean(),
      User.countDocuments(query)
    ]);

    res.json({
      success: true,
      data: { users, pagination: { page: Number(page), limit: safeLimit, total } }
    });
  } catch (err) {
    next(err);
  }
}

async function toggleUserActiveStatus(req, res, next) {
  try {
    const { isActive } = req.body;
    const targetUser = await User.findById(req.params.id);
    if (!targetUser) {
      throw new NotFoundError('User not found');
    }

    if (req.user.role !== ROLES.SUPER_ADMIN && targetUser.role !== ROLES.CUSTOMER) {
      throw new ForbiddenError('Only Super Admins can activate or suspend Admin accounts');
    }
    if (String(targetUser._id) === String(req.user._id)) {
      throw new ForbiddenError('You cannot deactivate your own account');
    }

    targetUser.isActive = Boolean(isActive);
    await targetUser.save();

    await recordAudit({
      actor: req.user,
      action: targetUser.isActive ? 'USER_ACTIVATED' : 'USER_SUSPENDED',
      resourceType: 'User',
      resourceId: targetUser._id,
      metadata: { targetEmail: targetUser.email, targetRole: targetUser.role },
      req
    });

    res.json({
      success: true,
      data: {
        user: {
          _id: targetUser._id,
          name: targetUser.name,
          email: targetUser.email,
          role: targetUser.role,
          isActive: targetUser.isActive
        }
      }
    });
  } catch (err) {
    next(err);
  }
}

async function getAdminReports(req, res, next) {
  try {
    const [
      bookingStats,
      paymentStats,
      seatStats,
      revenueByConcert,
      totalConcerts
    ] = await Promise.all([
      Booking.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$totalAmount' } } }
      ]),
      Payment.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 }, total: { $sum: '$amount' } } }
      ]),
      Seat.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),
      Booking.aggregate([
        { $match: { status: BOOKING_STATUS.CONFIRMED } },
        {
          $group: {
            _id: '$concertId',
            revenue: { $sum: '$totalAmount' },
            bookingsCount: { $sum: 1 },
            ticketsSold: { $sum: { $size: '$seatIds' } }
          }
        },
        {
          $lookup: {
            from: 'concerts',
            localField: '_id',
            foreignField: '_id',
            as: 'concert'
          }
        },
        { $unwind: '$concert' },
        {
          $project: {
            concertId: '$_id',
            title: '$concert.title',
            city: '$concert.city',
            totalSeats: '$concert.totalSeats',
            revenue: 1,
            bookingsCount: 1,
            ticketsSold: 1
          }
        },
        { $sort: { revenue: -1 } }
      ]),
      Concert.countDocuments()
    ]);

    const confirmedRevenue =
      paymentStats.find((p) => p._id === PAYMENT_STATUS.SUCCESS)?.total || 0;
    const refundedAmount =
      paymentStats.find((p) => p._id === PAYMENT_STATUS.REFUNDED)?.total || 0;

    res.json({
      success: true,
      data: {
        overview: {
          totalConcerts,
          confirmedRevenue,
          refundedAmount,
          bookingStats,
          seatStats: {
            available: seatStats.find((s) => s._id === SEAT_STATUS.AVAILABLE)?.count || 0,
            held: seatStats.find((s) => s._id === SEAT_STATUS.HELD)?.count || 0,
            booked: seatStats.find((s) => s._id === SEAT_STATUS.BOOKED)?.count || 0
          }
        },
        revenueByConcert
      }
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getAllBookings,
  listUsers,
  toggleUserActiveStatus,
  getAdminReports
};
