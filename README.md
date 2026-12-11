# SonicPass — Scalable Concert Seat Booking System

Production-style Concert Seat Booking Platform engineered for high-concurrency flash-sale traffic (50,000+ seats, 500,000+ burst users), strict zero-double-booking invariants, real-time Socket.IO seat maps, Razorpay test-mode integration, and full RBAC governance (`CUSTOMER`, `ADMIN`, `SUPER_ADMIN`).

## Architecture Highlights

- **Defense-in-Depth Concurrency Control** (`backend/src/services/bookingService.js`, `redisLockService.js`):
  1. **Lazy Expiration Check**: Expired `HELD` seats are reclaimed immediately before availability checks or hold attempts.
  2. **Atomic Redis Multi-Seat Lua Lock**: An all-or-nothing Lua script acquires `lock:concert:<id>:seat:<id>` keys with a unique `userId:holdToken` ownership value and 5-minute `PX` TTL. If any seat is already locked, zero locks are acquired.
  3. **Authoritative MongoDB ACID Transactions**: Inside a replica-set transaction, seats are sorted deterministically (preventing deadlocks) and reserved using conditional `Seat.findOneAndUpdate` filters (`AVAILABLE` or expired `HELD`).
  4. **Safe Token-Verified Lock Release**: Redis `DEL` is guarded by a Lua `GET == expectedValue` check so one user or a stale job can never release another user's lock.
  5. **Redis Failure Resilience**: If Redis is unavailable, the system degrades gracefully to MongoDB conditional transactions, preserving strict correctness.
  6. **Zero Orphan Payment Guarantee**: During payment verification (`paymentService.js`), if a hold expired or was lost before payment confirmation, the transaction aborts and initiates an automatic refund (`PAYMENT_AUTO_REFUNDED_HOLD_EXPIRED`).
- **Dual Expiration Engine** (`expirationService.js`, `bookingQueue.js`):
  - Delayed BullMQ job per booking (`delay = 300s`) + recurring 15s sweeper + lazy expiration checks.
- **Real-Time Seat Updates**:
  - Socket.IO concert rooms broadcast `seats:updated` events immediately on hold, release, expiry, confirmation, and cancellation.
- **Role-Based Dashboards**:
  - **Customer**: Browse concerts, live section/row seat map, 5-minute hold countdown, Razorpay test checkout, QR PDF ticket download (`pdfkit` + `qrcode`), booking history, cutoff-enforced cancellation & refund.
  - **Admin**: Create/update/delete concerts, bulk seat layout generator (supports 50,000+ seats in chunked `insertMany`), dynamic category pricing, booking & revenue reports, customer management.
  - **Super Admin**: Create/manage Admins, role permission matrix, platform settings, audit log explorer, infrastructure health report.

## Project Structure

```text
├── backend/
│   ├── src/
│   │   ├── config/         # Env, MongoDB transaction helper, Redis client
│   │   ├── controllers/    # Auth, Concert, Booking, Payment, Admin, SuperAdmin
│   │   ├── middlewares/    # JWT auth, RBAC, Redis rate limiter, Zod validation, errors
│   │   ├── models/         # 8 Mongoose schemas + documented indexes
│   │   ├── queues/         # BullMQ delayed hold expiration & periodic sweeper
│   │   ├── routes/         # Versioned /api/v1 REST routes
│   │   ├── scripts/        # Database seeder (demo users & concerts)
│   │   └── services/       # Booking, Payment, Redis Lua Locks, Expiration, PDF, Socket.IO
│   └── tests/              # Jest + Supertest + MongoMemoryReplSet concurrency suite
├── frontend/
│   └── src/
│       ├── api/            # Axios client with JWT interceptor
│       ├── components/     # Navbar, ProtectedRoute, Countdown, RazorpayCheckoutModal
│       ├── context/        # AuthContext
│       └── pages/          # Home, ConcertBooking, MyBookings, Admin, SuperAdmin, Auth
├── docs/
│   └── DATABASE_DESIGN.md  # Detailed schema & index rationale
├── docker-compose.yml      # MongoDB rs0 + Redis + Backend + Frontend
└── .github/workflows/ci.yml
```

## Quick Start

### Option 1: Docker Compose (Recommended)
```bash
docker compose up --build
```
Seed demo users & concerts:
```bash
docker compose exec backend npm run seed
```

### Option 2: Local Development (Requires MongoDB Replica Set `rs0` & Redis)
1. Copy `.env.example` to `.env` in `backend/` and `frontend/`.
2. Install & seed:
   ```bash
   npm install --prefix backend
   npm install --prefix frontend
   npm run seed --prefix backend
   ```
3. Run both servers:
   ```bash
   npm run dev
   ```

### Seeded Demo Accounts
- **Customer**: `customer@sonicpass.io` / `Password123!`
- **Admin**: `admin@sonicpass.io` / `Password123!`
- **Super Admin**: `superadmin@sonicpass.io` / `Password123!`

## Running Tests

Backend tests spin up an in-memory MongoDB Replica Set (`mongodb-memory-server`) and `ioredis-mock`, verifying 20-way race conditions, overlapping multi-seat atomicity, Redis outage fallback, hold expiration, post-expiry auto-refunds, PDF ticket generation, and RBAC:

```bash
npm test --prefix backend
```

Frontend production build check:
```bash
npm run build --prefix frontend
```
