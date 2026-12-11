const express = require('express');
const { z } = require('zod');
const paymentController = require('../controllers/paymentController');
const { authenticate } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');

const router = express.Router();

const createOrderSchema = z.object({
  bookingId: z.string().min(1),
  idempotencyKey: z.string().optional()
});

const verifySchema = z.object({
  bookingId: z.string().optional(),
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().optional(),
  razorpaySignature: z.string().optional(),
  simulateFailure: z.boolean().optional()
});

// Razorpay server-to-server webhook does not carry user JWT
router.post('/webhook', paymentController.handleWebhook);

router.use(authenticate);
router.post('/create-order', validate(createOrderSchema), paymentController.createOrder);
router.post('/verify', validate(verifySchema), paymentController.verifyPayment);
router.post('/simulate-authorization', paymentController.simulateTestAuthorization);

module.exports = router;
