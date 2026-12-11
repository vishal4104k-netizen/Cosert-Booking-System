const { Concert, CONCERT_STATUS } = require('../models/Concert');
const { Seat, SEAT_STATUS } = require('../models/Seat');
const { Booking, BOOKING_STATUS } = require('../models/Booking');
const {
  slugify,
  generateSeatLayout,
  getConcertAvailabilitySummary,
  getConcertSeats
} = require('../services/concertService');
const { cacheDelPattern } = require('../services/cacheService');
const { recordAudit } = require('../services/auditService');
const { BadRequestError, ConflictError, NotFoundError } = require('../utils/errors');

async function listConcerts(req, res, next) {
  try {
    const { city, search, status, includeAll } = req.query;
    const query = {};

    const isAdmin = req.user && (req.user.role === 'ADMIN' || req.user.role === 'SUPER_ADMIN');
    if (isAdmin && includeAll === 'true') {
      if (status) query.status = status;
    } else {
      query.status = { $in: [CONCERT_STATUS.PUBLISHED, CONCERT_STATUS.SOLDOUT] };
    }

    if (city) {
      query.city = new RegExp(`^${city.trim()}$`, 'i');
    }
    if (search) {
      const rx = new RegExp(search.trim(), 'i');
      query.$or = [{ title: rx }, { artist: rx }, { venue: rx }, { city: rx }];
    }

    const concerts = await Concert.find(query).sort({ eventDate: 1 }).lean();

    res.json({
      success: true,
      data: { concerts }
    });
  } catch (err) {
    next(err);
  }
}

async function getConcertById(req, res, next) {
  try {
    const concert = await Concert.findById(req.params.id).lean();
    if (!concert) {
      throw new NotFoundError('Concert not found');
    }

    const availability = await getConcertAvailabilitySummary(concert._id);

    res.json({
      success: true,
      data: { concert, availability }
    });
  } catch (err) {
    next(err);
  }
}

async function getSeatsForConcert(req, res, next) {
  try {
    const concert = await Concert.findById(req.params.id).lean();
    if (!concert) {
      throw new NotFoundError('Concert not found');
    }

    const { section, category, status, page, limit } = req.query;
    const result = await getConcertSeats({
      concertId: concert._id,
      section,
      category,
      status,
      page,
      limit
    });

    res.json({
      success: true,
      data: result
    });
  } catch (err) {
    next(err);
  }
}

async function getAvailability(req, res, next) {
  try {
    const concert = await Concert.findById(req.params.id).lean();
    if (!concert) {
      throw new NotFoundError('Concert not found');
    }
    const availability = await getConcertAvailabilitySummary(concert._id);
    res.json({
      success: true,
      data: { availability }
    });
  } catch (err) {
    next(err);
  }
}

async function createConcert(req, res, next) {
  try {
    const {
      title,
      artist,
      description,
      venue,
      city,
      country,
      eventDate,
      doorsOpenAt,
      bookingOpenAt,
      bannerUrl,
      status,
      categories
    } = req.body;

    const baseSlug = slugify(title);
    const slug = `${baseSlug}-${Date.now().toString(36)}`;

    const concert = await Concert.create({
      title,
      slug,
      artist,
      description,
      venue,
      city,
      country: country || 'India',
      eventDate: new Date(eventDate),
      doorsOpenAt: doorsOpenAt ? new Date(doorsOpenAt) : null,
      bookingOpenAt: bookingOpenAt ? new Date(bookingOpenAt) : new Date(),
      bannerUrl: bannerUrl || '',
      status: status || CONCERT_STATUS.PUBLISHED,
      categories: categories || [],
      createdBy: req.user._id
    });

    await recordAudit({
      actor: req.user,
      action: 'CONCERT_CREATED',
      resourceType: 'Concert',
      resourceId: concert._id,
      metadata: { title: concert.title, city: concert.city },
      req
    });

    res.status(201).json({
      success: true,
      data: { concert }
    });
  } catch (err) {
    next(err);
  }
}

async function updateConcert(req, res, next) {
  try {
    const concert = await Concert.findById(req.params.id);
    if (!concert) {
      throw new NotFoundError('Concert not found');
    }

    const updatable = [
      'title',
      'artist',
      'description',
      'venue',
      'city',
      'country',
      'eventDate',
      'doorsOpenAt',
      'bookingOpenAt',
      'bannerUrl',
      'status'
    ];

    for (const field of updatable) {
      if (req.body[field] !== undefined) {
        concert[field] = req.body[field];
      }
    }

    await concert.save();
    await cacheDelPattern(`concert:${concert._id}:`);

    await recordAudit({
      actor: req.user,
      action: 'CONCERT_UPDATED',
      resourceType: 'Concert',
      resourceId: concert._id,
      metadata: { updatedFields: Object.keys(req.body) },
      req
    });

    res.json({
      success: true,
      data: { concert }
    });
  } catch (err) {
    next(err);
  }
}

async function deleteConcert(req, res, next) {
  try {
    const concert = await Concert.findById(req.params.id);
    if (!concert) {
      throw new NotFoundError('Concert not found');
    }

    const activeBookings = await Booking.countDocuments({
      concertId: concert._id,
      status: { $in: [BOOKING_STATUS.CONFIRMED, BOOKING_STATUS.PENDING] }
    });

    if (activeBookings > 0) {
      throw new ConflictError(
        `Cannot delete concert with ${activeBookings} confirmed or pending bookings. Cancel bookings first.`
      );
    }

    await Seat.deleteMany({ concertId: concert._id });
    await Concert.deleteOne({ _id: concert._id });
    await cacheDelPattern(`concert:${concert._id}:`);

    await recordAudit({
      actor: req.user,
      action: 'CONCERT_DELETED',
      resourceType: 'Concert',
      resourceId: concert._id,
      metadata: { title: concert.title },
      req
    });

    res.json({
      success: true,
      message: 'Concert and associated seats deleted successfully'
    });
  } catch (err) {
    next(err);
  }
}

async function configureSeatLayout(req, res, next) {
  try {
    const result = await generateSeatLayout({
      concertId: req.params.id,
      layoutConfig: req.body,
      actor: req.user,
      req
    });

    res.status(201).json({
      success: true,
      data: result
    });
  } catch (err) {
    next(err);
  }
}

async function updateCategoryPricing(req, res, next) {
  try {
    const { category, price } = req.body;
    if (!category || typeof price !== 'number' || price < 0) {
      throw new BadRequestError('Valid category and non-negative price are required');
    }

    const concert = await Concert.findById(req.params.id);
    if (!concert) {
      throw new NotFoundError('Concert not found');
    }

    const catIndex = concert.categories.findIndex((c) => c.code === category);
    if (catIndex === -1) {
      throw new NotFoundError(`Category ${category} not configured on this concert`);
    }

    concert.categories[catIndex].price = price;
    await concert.save();

    // Update AVAILABLE seats only (HELD/BOOKED seats keep their locked booking price)
    const seatUpdate = await Seat.updateMany(
      { concertId: concert._id, category, status: SEAT_STATUS.AVAILABLE },
      { $set: { price } }
    );

    await cacheDelPattern(`concert:${concert._id}:`);

    await recordAudit({
      actor: req.user,
      action: 'TICKET_PRICE_UPDATED',
      resourceType: 'Concert',
      resourceId: concert._id,
      metadata: { category, newPrice: price, updatedSeats: seatUpdate.modifiedCount },
      req
    });

    res.json({
      success: true,
      data: {
        concert,
        updatedAvailableSeats: seatUpdate.modifiedCount
      }
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listConcerts,
  getConcertById,
  getSeatsForConcert,
  getAvailability,
  createConcert,
  updateConcert,
  deleteConcert,
  configureSeatLayout,
  updateCategoryPricing
};
