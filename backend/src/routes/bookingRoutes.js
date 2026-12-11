const express = require('express');
const { z } = require('zod');
const bookingController = require('../controllers/bookingController');
const { authenticate } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const { createRateLimiter } = require('../middlewares/rateLimiter');

const router = express.Router();

const bookingLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 60, prefix: 'rl:booking:' });

const holdSchema = z.object({
  concertId: z.string().min(1),
  seatIds: z.array(z.string().min(1)).min(1),
  idempotencyKey: z.string().optional()
});

router.use(authenticate);

router.post('/hold', bookingLimiter, validate(holdSchema), bookingController.createHold);
router.get('/my', bookingController.getMyBookings);
router.get('/:id', bookingController.getBookingById);
router.post('/:id/release', bookingController.releaseBookingHold);
router.post('/:id/cancel', bookingController.cancelBooking);
router.get('/:id/tickets', bookingController.getBookingTickets);
router.get('/:id/tickets/download', bookingController.downloadBookingTicketsPdf);

module.exports = router;
