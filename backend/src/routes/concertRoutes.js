const express = require('express');
const { z } = require('zod');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { User } = require('../models/User');
const concertController = require('../controllers/concertController');
const { authenticate, authorizeRoles } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');

const router = express.Router();

// Optional auth so admins can pass ?includeAll=true on GET /concerts
async function optionalAuth(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const decoded = jwt.verify(authHeader.slice(7).trim(), env.jwtSecret);
      req.user = await User.findById(decoded.sub).select('-passwordHash').lean();
    } catch (_err) {
      // ignore invalid optional token
    }
  }
  next();
}

const createConcertSchema = z.object({
  title: z.string().min(3).max(160),
  artist: z.string().min(2).max(120),
  description: z.string().min(10).max(4000),
  venue: z.string().min(2).max(200),
  city: z.string().min(2).max(100),
  country: z.string().optional(),
  eventDate: z.string(),
  doorsOpenAt: z.string().optional().nullable(),
  bookingOpenAt: z.string().optional(),
  bannerUrl: z.string().optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'SOLDOUT', 'CANCELLED', 'COMPLETED']).optional()
});

const layoutSchema = z.object({
  sections: z
    .array(
      z.object({
        name: z.string().min(1).max(30),
        category: z.enum(['VIP', 'PLATINUM', 'GOLD', 'SILVER', 'GENERAL']),
        price: z.number().min(0),
        rows: z.number().int().min(1).max(200),
        seatsPerRow: z.number().int().min(1).max(200),
        color: z.string().optional()
      })
    )
    .min(1)
});

router.get('/', optionalAuth, concertController.listConcerts);
router.get('/:id', concertController.getConcertById);
router.get('/:id/availability', concertController.getAvailability);
router.get('/:id/seats', concertController.getSeatsForConcert);

router.post(
  '/',
  authenticate,
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  validate(createConcertSchema),
  concertController.createConcert
);

router.patch(
  '/:id',
  authenticate,
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  concertController.updateConcert
);

router.delete(
  '/:id',
  authenticate,
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  concertController.deleteConcert
);

router.post(
  '/:id/layout',
  authenticate,
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  validate(layoutSchema),
  concertController.configureSeatLayout
);

router.patch(
  '/:id/pricing',
  authenticate,
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  concertController.updateCategoryPricing
);

module.exports = router;
