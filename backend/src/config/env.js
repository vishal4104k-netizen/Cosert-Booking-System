const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '5000', 10),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  mongodbUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/concert_booking?replicaSet=rs0',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  redisEnabled: process.env.REDIS_ENABLED !== 'false',
  jwtSecret: process.env.JWT_SECRET || 'dev_super_secret_jwt_key_change_in_production_32chars',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || 'rzp_test_demo_key',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || 'rzp_test_demo_secret',
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || 'rzp_webhook_demo_secret',
  paymentSimulationMode: process.env.PAYMENT_SIMULATION_MODE !== 'false',
  seatHoldDurationSeconds: parseInt(process.env.SEAT_HOLD_DURATION_SECONDS || '300', 10),
  maxSeatsPerBooking: parseInt(process.env.MAX_SEATS_PER_BOOKING || '6', 10),
  cancellationCutoffHours: parseInt(process.env.CANCELLATION_CUTOFF_HOURS || '24', 10),
  serviceFeePercent: parseFloat(process.env.SERVICE_FEE_PERCENT || '5'),
  expirationSweepIntervalMs: parseInt(process.env.EXPIRATION_SWEEP_INTERVAL_MS || '15000', 10)
};

module.exports = env;
