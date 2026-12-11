const { connectDB, disconnectDB } = require('../config/db');
const { User, ROLES } = require('../models/User');
const { Concert, CONCERT_STATUS } = require('../models/Concert');
const { PlatformSettings, DEFAULT_ROLE_PERMISSIONS } = require('../models/PlatformSettings');
const { generateSeatLayout } = require('../services/concertService');

async function seedDatabase() {
  // 1. Platform Settings
  await PlatformSettings.findOneAndUpdate(
    { key: 'global' },
    {
      $setOnInsert: {
        key: 'global',
        seatHoldDurationSeconds: 300,
        maxSeatsPerBooking: 6,
        cancellationCutoffHours: 24,
        serviceFeePercent: 5,
        maintenanceMode: false,
        rolePermissions: DEFAULT_ROLE_PERMISSIONS
      }
    },
    { upsert: true, new: true }
  );

  // 2. Seed Users (Super Admin, Admin, Customer)
  const usersToSeed = [
    {
      name: 'Aria Vance (Super Admin)',
      email: 'superadmin@sonicpass.io',
      password: 'Password123!',
      role: ROLES.SUPER_ADMIN
    },
    {
      name: 'Marcus Chen (Admin)',
      email: 'admin@sonicpass.io',
      password: 'Password123!',
      role: ROLES.ADMIN
    },
    {
      name: 'Maya Patel (Customer)',
      email: 'customer@sonicpass.io',
      password: 'Password123!',
      role: ROLES.CUSTOMER
    }
  ];

  let adminUser = null;
  for (const u of usersToSeed) {
    let existing = await User.findOne({ email: u.email });
    if (!existing) {
      const passwordHash = await User.hashPassword(u.password);
      existing = await User.create({
        name: u.name,
        email: u.email,
        passwordHash,
        role: u.role
      });
      console.log(`[Seed] Created ${u.role}: ${u.email} / ${u.password}`);
    }
    if (u.role === ROLES.ADMIN) adminUser = existing;
  }

  // 3. Seed Sample Concerts
  const existingConcerts = await Concert.countDocuments();
  if (existingConcerts === 0) {
    const futureDate1 = new Date(Date.now() + 21 * 24 * 60 * 60 * 1000);
    const futureDate2 = new Date(Date.now() + 35 * 24 * 60 * 60 * 1000);

    const c1 = await Concert.create({
      title: 'Coldplay: Music of the Spheres World Tour',
      slug: 'coldplay-spheres-mumbai',
      artist: 'Coldplay',
      description:
        'Experience an unforgettable stadium spectacle with synchronized LED wristbands, pyrotechnics, and multi-tier seating.',
      venue: 'DY Patil Stadium',
      city: 'Mumbai',
      country: 'India',
      eventDate: futureDate1,
      doorsOpenAt: new Date(futureDate1.getTime() - 2 * 60 * 60 * 1000),
      bookingOpenAt: new Date(Date.now() - 60 * 60 * 1000),
      bannerUrl: 'https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=1200&q=80',
      status: CONCERT_STATUS.PUBLISHED,
      createdBy: adminUser._id
    });

    await generateSeatLayout({
      concertId: c1._id,
      layoutConfig: {
        sections: [
          { name: 'VIP-FRONT', category: 'VIP', price: 12500, rows: 5, seatsPerRow: 20, color: '#f59e0b' },
          { name: 'PLATINUM-A', category: 'PLATINUM', price: 8500, rows: 8, seatsPerRow: 25, color: '#8b5cf6' },
          { name: 'GOLD-EAST', category: 'GOLD', price: 5000, rows: 10, seatsPerRow: 30, color: '#eab308' },
          { name: 'SILVER-UPPER', category: 'SILVER', price: 2500, rows: 10, seatsPerRow: 40, color: '#64748b' }
        ]
      },
      actor: adminUser
    });

    const c2 = await Concert.create({
      title: 'A.R. Rahman Live: Symphony of Light',
      slug: 'ar-rahman-symphony-bengaluru',
      artist: 'A.R. Rahman',
      description:
        'A grand orchestral evening featuring iconic hits, immersive surround sound, and bespoke acoustic sections.',
      venue: 'Palace Grounds Arena',
      city: 'Bengaluru',
      country: 'India',
      eventDate: futureDate2,
      doorsOpenAt: new Date(futureDate2.getTime() - 90 * 60 * 1000),
      bookingOpenAt: new Date(Date.now() - 60 * 60 * 1000),
      bannerUrl: 'https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=1200&q=80',
      status: CONCERT_STATUS.PUBLISHED,
      createdBy: adminUser._id
    });

    await generateSeatLayout({
      concertId: c2._id,
      layoutConfig: {
        sections: [
          { name: 'VIP-ROYAL', category: 'VIP', price: 9999, rows: 4, seatsPerRow: 20, color: '#f59e0b' },
          { name: 'GOLD-CENTER', category: 'GOLD', price: 4500, rows: 8, seatsPerRow: 25, color: '#eab308' },
          { name: 'GENERAL-LAWN', category: 'GENERAL', price: 1800, rows: 10, seatsPerRow: 30, color: '#10b981' }
        ]
      },
      actor: adminUser
    });

    console.log('[Seed] Created 2 sample concerts with configured seat layouts');
  }
}

if (require.main === module) {
  (async () => {
    try {
      await connectDB();
      console.log('[Seed] Connected to MongoDB');
      await seedDatabase();
      await disconnectDB();
      console.log('[Seed] Done');
    } catch (err) {
      console.error('[Seed Error]', err);
      process.exit(1);
    }
  })();
}

module.exports = { seedDatabase };
