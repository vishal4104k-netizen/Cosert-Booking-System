const mongoose = require('mongoose');
const { Concert, CONCERT_STATUS } = require('../models/Concert');
const { Seat, SEAT_STATUS } = require('../models/Seat');
const { Booking, BOOKING_STATUS } = require('../models/Booking');
const { releaseExpiredForConcert } = require('./expirationService');
const { cacheGet, cacheSet, cacheDelPattern } = require('./cacheService');
const { recordAudit } = require('./auditService');
const { BadRequestError, ConflictError, NotFoundError } = require('../utils/errors');

function slugify(text) {
  return `${text}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Generates up to 50,000+ seats cleanly in chunks using unordered insertMany
 * to avoid memory spikes and single-batch BSON limits.
 */
async function generateSeatLayout({ concertId, layoutConfig, actor = null, req = null }) {
  const concert = await Concert.findById(concertId);
  if (!concert) {
    throw new NotFoundError('Concert not found');
  }

  const existingBookings = await Booking.countDocuments({
    concertId,
    status: { $in: [BOOKING_STATUS.CONFIRMED, BOOKING_STATUS.PENDING] }
  });

  if (existingBookings > 0) {
    throw new ConflictError('Cannot regenerate seat layout after bookings or active holds exist');
  }

  // Clear old seats if reconfiguring before any bookings exist
  await Seat.deleteMany({ concertId });

  const sections = layoutConfig.sections || [];
  if (!sections.length) {
    throw new BadRequestError('At least one section configuration is required');
  }

  const categoryTotals = new Map();
  const categoryMeta = new Map();
  const BATCH_SIZE = 2500;
  let batch = [];
  let totalGenerated = 0;

  for (const sec of sections) {
    const {
      name: sectionName,
      category,
      price,
      rows = 10,
      seatsPerRow = 20,
      color = '#6366f1'
    } = sec;

    if (!categoryMeta.has(category)) {
      categoryMeta.set(category, { code: category, name: category, price, color, totalSeats: 0 });
    }

    for (let r = 0; r < rows; r += 1) {
      // Label rows A..Z, AA..ZZ, etc. to support large 50,000-seat stadiums
      const rowLabel = numberToRowLabel(r);
      for (let c = 1; c <= seatsPerRow; c += 1) {
        const seatNumber = `${sectionName}-${rowLabel}-${String(c).padStart(3, '0')}`;
        batch.push({
          concertId: concert._id,
          seatNumber,
          section: sectionName,
          row: rowLabel,
          column: c,
          category,
          price,
          status: SEAT_STATUS.AVAILABLE
        });

        totalGenerated += 1;
        categoryTotals.set(category, (categoryTotals.get(category) || 0) + 1);

        if (batch.length >= BATCH_SIZE) {
          await Seat.insertMany(batch, { ordered: false });
          batch = [];
        }
      }
    }
  }

  if (batch.length > 0) {
    await Seat.insertMany(batch, { ordered: false });
  }

  const categories = Array.from(categoryMeta.values()).map((cat) => ({
    ...cat,
    totalSeats: categoryTotals.get(cat.code) || 0
  }));

  concert.categories = categories;
  concert.totalSeats = totalGenerated;
  concert.bookedSeatsCount = 0;
  await concert.save();

  await cacheDelPattern(`concert:${concertId}:`);

  await recordAudit({
    actor,
    action: 'SEAT_LAYOUT_CONFIGURED',
    resourceType: 'Concert',
    resourceId: concert._id,
    metadata: { totalSeats: totalGenerated, sectionsCount: sections.length },
    req
  });

  return { concert: concert.toObject(), totalSeatsGenerated: totalGenerated };
}

function numberToRowLabel(index) {
  let n = index;
  let label = '';
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

/**
 * Returns real-time availability summary per section & category using MongoDB aggregation
 * (backed by compound index { concertId: 1, status: 1, category: 1 }) + short Redis caching.
 */
async function getConcertAvailabilitySummary(concertId) {
  await releaseExpiredForConcert(concertId);

  const cacheKey = `concert:${concertId}:availability:summary`;
  const cached = await cacheGet(cacheKey);
  if (cached) return cached;

  const objectId = new mongoose.Types.ObjectId(concertId);
  const [byCategory, bySection] = await Promise.all([
    Seat.aggregate([
      { $match: { concertId: objectId } },
      {
        $group: {
          _id: { category: '$category', status: '$status' },
          count: { $sum: 1 },
          minPrice: { $min: '$price' },
          maxPrice: { $max: '$price' }
        }
      }
    ]),
    Seat.aggregate([
      { $match: { concertId: objectId } },
      {
        $group: {
          _id: { section: '$section', category: '$category', status: '$status' },
          count: { $sum: 1 },
          price: { $first: '$price' }
        }
      }
    ])
  ]);

  const summary = {
    total: 0,
    available: 0,
    held: 0,
    booked: 0,
    categories: {},
    sections: {}
  };

  for (const row of byCategory) {
    const { category, status } = row._id;
    if (!summary.categories[category]) {
      summary.categories[category] = { available: 0, held: 0, booked: 0, total: 0, price: row.minPrice };
    }
    const key = status.toLowerCase();
    summary.categories[category][key] = row.count;
    summary.categories[category].total += row.count;
    summary[key] += row.count;
    summary.total += row.count;
  }

  for (const row of bySection) {
    const { section, category, status } = row._id;
    if (!summary.sections[section]) {
      summary.sections[section] = { section, category, price: row.price, available: 0, held: 0, booked: 0, total: 0 };
    }
    const key = status.toLowerCase();
    summary.sections[section][key] = row.count;
    summary.sections[section].total += row.count;
  }

  const result = {
    ...summary,
    sectionsList: Object.values(summary.sections).sort((a, b) => a.section.localeCompare(b.section))
  };

  await cacheSet(cacheKey, result, 5);
  return result;
}

/**
 * Fetches paginated / section-filtered seats so 50,000-seat concerts load smoothly in sub-50ms.
 */
async function getConcertSeats({ concertId, section = null, category = null, status = null, page = 1, limit = 250 }) {
  await releaseExpiredForConcert(concertId);

  const query = { concertId };
  if (section) query.section = section;
  if (category) query.category = category;
  if (status) query.status = status;

  const safeLimit = Math.min(Math.max(Number(limit) || 250, 1), 1000);
  const safePage = Math.max(Number(page) || 1, 1);
  const skip = (safePage - 1) * safeLimit;

  const [seats, total] = await Promise.all([
    Seat.find(query)
      .select('seatNumber section row column category price status heldBy holdExpiresAt')
      .sort({ section: 1, row: 1, column: 1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    Seat.countDocuments(query)
  ]);

  return {
    seats,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit)
    }
  };
}

module.exports = {
  slugify,
  generateSeatLayout,
  getConcertAvailabilitySummary,
  getConcertSeats
};
