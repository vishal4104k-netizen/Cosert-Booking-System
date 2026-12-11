const crypto = require('crypto');
const env = require('../config/env');
const {
  createPaymentOrder,
  verifyAndConfirmPayment,
  computeRazorpaySignature,
  isSimulatedMode
} = require('../services/paymentService');
const { Payment } = require('../models/Payment');
const { ForbiddenError, BadRequestError } = require('../utils/errors');

async function createOrder(req, res, next) {
  try {
    const { bookingId } = req.body;
    const idempotencyKey = req.headers['idempotency-key'] || req.body.idempotencyKey || null;

    const result = await createPaymentOrder({
      userId: req.user._id,
      bookingId,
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

async function verifyPayment(req, res, next) {
  try {
    const {
      bookingId,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      simulateFailure
    } = req.body;

    const result = await verifyAndConfirmPayment({
      userId: req.user._id,
      bookingId,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      simulateFailure: Boolean(simulateFailure),
      req,
      actor: req.user
    });

    res.json({
      success: true,
      data: result
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Generates a valid Razorpay test-mode paymentId & HMAC signature ONLY when PAYMENT_SIMULATION_MODE
 * is active, allowing the UI simulated checkout modal to exercise the real signature verification flow.
 */
async function simulateTestAuthorization(req, res, next) {
  try {
    if (!isSimulatedMode()) {
      throw new ForbiddenError('Payment simulation endpoint is disabled in live Razorpay mode');
    }

    const { razorpayOrderId } = req.body;
    if (!razorpayOrderId) {
      throw new BadRequestError('razorpayOrderId is required');
    }

    const payment = await Payment.findOne({ razorpayOrderId }).lean();
    if (!payment || String(payment.userId) !== String(req.user._id)) {
      throw new ForbiddenError('Unauthorized order reference');
    }

    const razorpayPaymentId = `pay_sim_${crypto.randomBytes(7).toString('hex')}`;
    const razorpaySignature = computeRazorpaySignature(razorpayOrderId, razorpayPaymentId);

    res.json({
      success: true,
      data: {
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature
      }
    });
  } catch (err) {
    next(err);
  }
}

async function handleWebhook(req, res, next) {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const rawBody = JSON.stringify(req.body);
    const expected = crypto
      .createHmac('sha256', env.razorpayWebhookSecret)
      .update(rawBody)
      .digest('hex');

    if (!signature || signature !== expected) {
      return res.status(400).json({ success: false, error: { message: 'Invalid webhook signature' } });
    }

    const event = req.body.event;
    if (event === 'payment.captured') {
      const entity = req.body.payload?.payment?.entity;
      if (entity?.order_id && entity?.id) {
        const payment = await Payment.findOne({ razorpayOrderId: entity.order_id }).lean();
        if (payment && payment.status !== 'SUCCESS') {
          const sig = computeRazorpaySignature(entity.order_id, entity.id);
          await verifyAndConfirmPayment({
            userId: payment.userId,
            bookingId: payment.bookingId,
            razorpayOrderId: entity.order_id,
            razorpayPaymentId: entity.id,
            razorpaySignature: sig
          });
        }
      }
    }

    return res.json({ success: true, received: true });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createOrder,
  verifyPayment,
  simulateTestAuthorization,
  handleWebhook
};
