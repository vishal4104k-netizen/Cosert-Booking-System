# Database Design & Indexing Strategy

SonicPass uses **MongoDB (Replica Set)** with Mongoose ODM to provide ACID multi-document transactions alongside **Redis** for sub-millisecond temporary seat locking.

## Collections Overview

1. **Users** (`backend/src/models/User.js`)
   - Stores Customer, Admin, and Super Admin accounts, bcrypt password hashes, active status, and custom permission overrides.
   - **Indexes**:
     - `{ email: 1 }` (`unique: true`): Enforces unique account emails and O(1)/O(log N) authentication lookups.
     - `{ role: 1, isActive: 1 }`: Accelerates Admin/Super Admin user management tables.

2. **Concerts** (`backend/src/models/Concert.js`)
   - Stores event metadata, booking open timestamp, category pricing tiers, and aggregate seat counters (`totalSeats`, `bookedSeatsCount`).
   - **Indexes**:
     - `{ slug: 1 }` (`unique: true`): SEO/URL-safe unique concert lookup.
     - `{ status: 1, eventDate: 1 }`: Public catalog listing filtered to `PUBLISHED` events sorted chronologically.
     - `{ city: 1, status: 1, eventDate: 1 }`: City-filtered concert discovery.
     - `{ bookingOpenAt: 1 }`: Identifies upcoming sales windows.

3. **Seats** (`backend/src/models/Seat.js`)
   - Designed for **50,000+ seats per concert**. MongoDB remains the single source of truth for seat state (`AVAILABLE`, `HELD`, `BOOKED`).
   - **Indexes**:
     - `{ concertId: 1, seatNumber: 1 }` (`unique: true`): Prevents duplicate seat numbers inside a concert.
     - `{ concertId: 1, status: 1, category: 1 }`: Powers category availability aggregations without scanning all 50,000 seats.
     - `{ concertId: 1, section: 1, row: 1, column: 1 }`: Powers paginated section-by-section UI seat map rendering.
     - `{ status: 1, holdExpiresAt: 1 }`: Enables the BullMQ/periodic expiration sweeper to find expired `HELD` seats in `O(log N + K)` without a collection scan. **TTL indexes are intentionally NOT used** because TTL deletes documents asynchronously (~60s interval) whereas seats must transition back to `AVAILABLE`.
     - `{ bookingId: 1 }` (`sparse: true`): Fast seat updates on confirmation, expiration, and cancellation.
     - `{ heldBy: 1, concertId: 1, status: 1 }` (`sparse: true`): Fast lookup of active holds per user.

4. **Bookings** (`backend/src/models/Booking.js`)
   - Tracks `PENDING`, `CONFIRMED`, `EXPIRED`, `CANCELLED`, and `PAYMENT_FAILED` reservations with immutable `seatSnapshot` pricing.
   - **Indexes**:
     - `{ bookingReference: 1 }` (`unique: true`): Human-readable unique booking lookup.
     - `{ userId: 1, createdAt: -1 }`: Customer booking history sorted newest-first.
     - `{ status: 1, holdExpiresAt: 1 }`: Expiration sweeper locates expired `PENDING` bookings efficiently.
     - `{ concertId: 1, status: 1, createdAt: -1 }`: Admin concert booking monitoring and revenue aggregation.
     - `{ idempotencyKey: 1 }` (`unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } }`): Prevents duplicate holds on client retries without colliding when omitted/null.

5. **Payments** (`backend/src/models/Payment.js`)
   - Tracks Razorpay orders, payment signatures, and automatic/cancellation refunds (`CREATED`, `PENDING`, `SUCCESS`, `FAILED`, `REFUNDED`).
   - **Indexes**:
     - `{ razorpayOrderId: 1 }` (`unique: true`): Prevents duplicate payment records per gateway order.
     - `{ razorpayPaymentId: 1 }` (`unique: true, partialFilterExpression: { razorpayPaymentId: { $type: 'string' } }`): Prevents replay attacks or double settlement of the same payment ID.
     - `{ bookingId: 1, status: 1 }`, `{ userId: 1, createdAt: -1 }`, `{ status: 1, createdAt: -1 }`.
     - `{ idempotencyKey: 1 }` (`unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } }`): Idempotent order creation.

6. **Tickets** (`backend/src/models/Ticket.js`)
   - Issued inside the confirmation transaction, one per seat, with QR payload for venue entry and PDF export.
   - **Indexes**:
     - `{ ticketCode: 1 }` (`unique: true`): Unique gate barcode/QR identifier.
     - `{ bookingId: 1, seatId: 1 }` (`unique: true`): Prevents duplicate tickets within a booking.
     - `{ seatId: 1 }` (`unique: true, partialFilterExpression: { status: 'VALID' }`): **Database-level double-sell guarantee** — mathematically prevents any seat from ever having two `VALID` tickets simultaneously.
     - `{ userId: 1, createdAt: -1 }`, `{ concertId: 1, status: 1 }`.

7. **AuditLogs** (`backend/src/models/AuditLog.js`)
   - Immutable security and operational audit trail for bookings, refunds, admin mutations, and settings changes.
   - **Indexes**:
     - `{ createdAt: -1 }`, `{ actorId: 1, createdAt: -1 }`, `{ resourceType: 1, resourceId: 1, createdAt: -1 }`, `{ action: 1, createdAt: -1 }`.

8. **PlatformSettings** (`backend/src/models/PlatformSettings.js`)
   - Singleton configuration (`key: 'global'`) storing hold duration, max seats per booking, cancellation cutoff hours, service fee %, maintenance mode, and the RBAC role-permission matrix.
