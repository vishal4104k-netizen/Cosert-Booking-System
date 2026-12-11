const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const { User, ROLES } = require('../src/models/User');
const { Concert, CONCERT_STATUS } = require('../src/models/Concert');
const { Seat, SEAT_STATUS } = require('../src/models/Seat');
const { Booking, BOOKING_STATUS } = require('../src/models/Booking');
const { Payment, PAYMENT_STATUS } = require('../src/models/Payment');
const { Ticket } = require('../src/models/Ticket');
const { generateSeatLayout } = require('../src/services/concertService');
const { sweepExpiredHolds } = require('../src/services/expirationService');
const { computeRazorpaySignature } = require('../src/services/paymentService');
const { setRedisClient } = require('../src/config/redis');
const { signAccessToken } = require('../src/middlewares/auth');

async function createTestUser(index, role = ROLES.CUSTOMER) {
  const passwordHash = await User.hashPassword('Password123!');
  const user = await User.create({
    name: `Test User ${index}`,
    email: `user${index}-${Date.now()}-${Math.random()}@test.com`,
    passwordHash,
    role
  });
  return { user, token: signAccessToken(user) };
}

async function createTestConcertWithSeats(adminUser, rows = 2, seatsPerRow = 5) {
  const concert = await Concert.create({
    title: 'Concurrency Test Live Show',
    slug: `concurrency-show-${Date.now()}-${Math.random()}`,
    artist: 'Test Orchestra',
    description: 'High concurrency load test concert event',
    venue: 'Main Arena',
    city: 'Mumbai',
    eventDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    bookingOpenAt: new Date(Date.now() - 60000),
    status: CONCERT_STATUS.PUBLISHED,
    createdBy: adminUser._id
  });

  await generateSeatLayout({
    concertId: concert._id,
    layoutConfig: {
      sections: [{ name: 'VIP', category: 'VIP', price: 5000, rows, seatsPerRow }]
    },
    actor: adminUser
  });

  const seats = await Seat.find({ concertId: concert._id }).sort({ seatNumber: 1 }).lean();
  return { concert, seats };
}

describe('Concurrent Seat Booking & Payment Integrity', () => {
  test('20 concurrent requests for the same seat: exactly 1 succeeds and 19 receive 409', async () => {
    const { user: admin } = await createTestUser('admin', ROLES.ADMIN);
    const { concert, seats } = await createTestConcertWithSeats(admin, 1, 5);
    const targetSeatId = String(seats[0]._id);

    const users = await Promise.all(
      Array.from({ length: 20 }, (_, i) => createTestUser(i + 1))
    );

    const responses = await Promise.all(
      users.map(({ token }) =>
        request(app)
          .post('/api/v1/bookings/hold')
          .set('Authorization', `Bearer ${token}`)
          .send({ concertId: String(concert._id), seatIds: [targetSeatId] })
      )
    );

    const successes = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(19);

    const dbSeat = await Seat.findById(targetSeatId).lean();
    expect(dbSeat.status).toBe(SEAT_STATUS.HELD);
    expect(String(dbSeat.bookingId)).toBe(String(successes[0].body.data.booking._id));
  });

  test('Overlapping multi-seat concurrent requests are atomic (all-or-nothing, zero partial holds)', async () => {
    const { user: admin } = await createTestUser('admin-overlap', ROLES.ADMIN);
    const { concert, seats } = await createTestConcertWithSeats(admin, 1, 5);
    const [s1, s2, s3] = seats.map((s) => String(s._id));

    const u1 = await createTestUser('A');
    const u2 = await createTestUser('B');

    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/v1/bookings/hold')
        .set('Authorization', `Bearer ${u1.token}`)
        .send({ concertId: String(concert._id), seatIds: [s1, s2] }),
      request(app)
        .post('/api/v1/bookings/hold')
        .set('Authorization', `Bearer ${u2.token}`)
        .send({ concertId: String(concert._id), seatIds: [s3, s2] }) // reversed order overlap!
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const winner = res1.status === 201 ? u1.user : u2.user;
    const loserSeat = res1.status === 201 ? s3 : s1;

    // The non-overlapping seat of the losing user MUST remain AVAILABLE
    const loserSeatDoc = await Seat.findById(loserSeat).lean();
    expect(loserSeatDoc.status).toBe(SEAT_STATUS.AVAILABLE);

    const s2Doc = await Seat.findById(s2).lean();
    expect(String(s2Doc.heldBy)).toBe(String(winner._id));
  });

  test('Redis failure graceful fallback: MongoDB conditional transactions still prevent double-booking', async () => {
    const { user: admin } = await createTestUser('admin-degraded', ROLES.ADMIN);
    const { concert, seats } = await createTestConcertWithSeats(admin, 1, 4);
    const targetSeatId = String(seats[0]._id);

    // Simulate Redis cluster outage
    setRedisClient(null, false);

    const users = await Promise.all(
      Array.from({ length: 10 }, (_, i) => createTestUser(`deg-${i}`))
    );

    const responses = await Promise.all(
      users.map(({ token }) =>
        request(app)
          .post('/api/v1/bookings/hold')
          .set('Authorization', `Bearer ${token}`)
          .send({ concertId: String(concert._id), seatIds: [targetSeatId] })
      )
    );

    expect(responses.filter((r) => r.status === 201)).toHaveLength(1);
    expect(responses.filter((r) => r.status === 409)).toHaveLength(9);
  });

  test('User B cannot release User A seat hold', async () => {
    const { user: admin } = await createTestUser('admin-rel', ROLES.ADMIN);
    const { concert, seats } = await createTestConcertWithSeats(admin, 1, 3);
    const uA = await createTestUser('A');
    const uB = await createTestUser('B');

    const holdRes = await request(app)
      .post('/api/v1/bookings/hold')
      .set('Authorization', `Bearer ${uA.token}`)
      .send({ concertId: String(concert._id), seatIds: [String(seats[0]._id)] });

    expect(holdRes.status).toBe(201);
    const bookingId = holdRes.body.data.booking._id;

    const releaseByB = await request(app)
      .post(`/api/v1/bookings/${bookingId}/release`)
      .set('Authorization', `Bearer ${uB.token}`);

    expect(releaseByB.status).toBe(403);

    const seatDoc = await Seat.findById(seats[0]._id).lean();
    expect(seatDoc.status).toBe(SEAT_STATUS.HELD);
    expect(String(seatDoc.heldBy)).toBe(String(uA.user._id));
  });

  test('Expired holds are released automatically by sweeper and lazy checks', async () => {
    const { user: admin } = await createTestUser('admin-exp', ROLES.ADMIN);
    const { concert, seats } = await createTestConcertWithSeats(admin, 1, 3);
    const uA = await createTestUser('exp-A');
    const uB = await createTestUser('exp-B');

    const holdRes = await request(app)
      .post('/api/v1/bookings/hold')
      .set('Authorization', `Bearer ${uA.token}`)
      .send({ concertId: String(concert._id), seatIds: [String(seats[0]._id)] });

    const bookingId = holdRes.body.data.booking._id;

    // Fast-forward expiration into the past
    const past = new Date(Date.now() - 10000);
    await Booking.updateOne({ _id: bookingId }, { $set: { holdExpiresAt: past } });
    await Seat.updateOne({ _id: seats[0]._id }, { $set: { holdExpiresAt: past } });

    const sweepResult = await sweepExpiredHolds();
    expect(sweepResult.totalReleasedBookings).toBe(1);
    expect(sweepResult.totalReleasedSeats).toBe(1);

    const expiredBooking = await Booking.findById(bookingId).lean();
    expect(expiredBooking.status).toBe(BOOKING_STATUS.EXPIRED);

    // User B can now cleanly acquire the same seat
    const holdB = await request(app)
      .post('/api/v1/bookings/hold')
      .set('Authorization', `Bearer ${uB.token}`)
      .send({ concertId: String(concert._id), seatIds: [String(seats[0]._id)] });

    expect(holdB.status).toBe(201);
  });

  test('Payment completed after hold expiration triggers automatic refund (user never pays without receiving seat)', async () => {
    const { user: admin } = await createTestUser('admin-payexp', ROLES.ADMIN);
    const { concert, seats } = await createTestConcertWithSeats(admin, 1, 3);
    const uA = await createTestUser('payexp-A');
    const uB = await createTestUser('payexp-B');

    const holdRes = await request(app)
      .post('/api/v1/bookings/hold')
      .set('Authorization', `Bearer ${uA.token}`)
      .send({ concertId: String(concert._id), seatIds: [String(seats[0]._id)] });

    const bookingId = holdRes.body.data.booking._id;

    // Create Razorpay order while hold is still valid
    const orderRes = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${uA.token}`)
      .send({ bookingId });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.razorpayOrder.id;

    // Simulate hold expiring & User B grabbing the seat before User A finishes paying
    const past = new Date(Date.now() - 5000);
    await Booking.updateOne({ _id: bookingId }, { $set: { holdExpiresAt: past } });
    await Seat.updateOne({ _id: seats[0]._id }, { $set: { holdExpiresAt: past } });

    const holdB = await request(app)
      .post('/api/v1/bookings/hold')
      .set('Authorization', `Bearer ${uB.token}`)
      .send({ concertId: String(concert._id), seatIds: [String(seats[0]._id)] });
    expect(holdB.status).toBe(201);

    // User A submits valid Razorpay payment signature
    const payId = 'pay_late_123456';
    const sig = computeRazorpaySignature(orderId, payId);
    const verifyRes = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${uA.token}`)
      .send({
        bookingId,
        razorpayOrderId: orderId,
        razorpayPaymentId: payId,
        razorpaySignature: sig
      });

    expect(verifyRes.status).toBe(409);
    expect(verifyRes.body.error.message).toMatch(/refund/i);

    const paymentDoc = await Payment.findOne({ razorpayOrderId: orderId }).lean();
    expect(paymentDoc.status).toBe(PAYMENT_STATUS.REFUNDED);
    expect(paymentDoc.refundId).toBeTruthy();

    // User B still owns the hold!
    const seatDoc = await Seat.findById(seats[0]._id).lean();
    expect(String(seatDoc.heldBy)).toBe(String(uB.user._id));
    expect(await Ticket.countDocuments({ seatId: seats[0]._id })).toBe(0);
  });

  test('Full end-to-end booking: hold -> order -> signature verify -> tickets PDF -> cancel & refund', async () => {
    const { user: admin } = await createTestUser('admin-e2e', ROLES.ADMIN);
    const { concert, seats } = await createTestConcertWithSeats(admin, 1, 4);
    const customer = await createTestUser('e2e-cust');
    const selectedIds = [String(seats[0]._id), String(seats[1]._id)];

    // 1. Hold seats
    const holdRes = await request(app)
      .post('/api/v1/bookings/hold')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ concertId: String(concert._id), seatIds: selectedIds });
    expect(holdRes.status).toBe(201);
    const bookingId = holdRes.body.data.booking._id;

    // 2. Create payment order
    const orderRes = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ bookingId });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.razorpayOrder.id;

    // 3. Verify payment with valid signature
    const payId = 'pay_e2e_valid_999';
    const sig = computeRazorpaySignature(orderId, payId);
    const verifyRes = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({
        bookingId,
        razorpayOrderId: orderId,
        razorpayPaymentId: payId,
        razorpaySignature: sig
      });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.booking.status).toBe(BOOKING_STATUS.CONFIRMED);
    expect(verifyRes.body.data.tickets).toHaveLength(2);

    // 4. Download PDF tickets
    const pdfRes = await request(app)
      .get(`/api/v1/bookings/${bookingId}/tickets/download`)
      .set('Authorization', `Bearer ${customer.token}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toMatch(/application\/pdf/);

    // 5. Cancel confirmed booking (event is 10 days away, cutoff is 24h)
    const cancelRes = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ reason: 'Schedule change' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.booking.status).toBe(BOOKING_STATUS.CANCELLED);

    // Seats are AVAILABLE again and payment is REFUNDED
    const s0 = await Seat.findById(seats[0]._id).lean();
    expect(s0.status).toBe(SEAT_STATUS.AVAILABLE);
    const pDoc = await Payment.findOne({ razorpayOrderId: orderId }).lean();
    expect(pDoc.status).toBe(PAYMENT_STATUS.REFUNDED);
  });
});
