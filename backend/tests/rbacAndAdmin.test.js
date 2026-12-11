const request = require('supertest');
const app = require('../src/app');
const { User, ROLES } = require('../src/models/User');
const { AuditLog } = require('../src/models/AuditLog');
const { signAccessToken } = require('../src/middlewares/auth');

async function seedRoleUser(role) {
  const passwordHash = await User.hashPassword('Password123!');
  const user = await User.create({
    name: `${role} User`,
    email: `${role.toLowerCase()}-${Date.now()}-${Math.random()}@test.com`,
    passwordHash,
    role
  });
  return { user, token: signAccessToken(user) };
}

describe('RBAC, Admin, and Super Admin Governance', () => {
  test('Role boundaries: Customer blocked from Admin, Admin blocked from Super Admin', async () => {
    const customer = await seedRoleUser(ROLES.CUSTOMER);
    const admin = await seedRoleUser(ROLES.ADMIN);

    const custAdminRes = await request(app)
      .get('/api/v1/admin/reports')
      .set('Authorization', `Bearer ${customer.token}`);
    expect(custAdminRes.status).toBe(403);

    const adminSuperRes = await request(app)
      .get('/api/v1/super-admin/audit-logs')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminSuperRes.status).toBe(403);
  });

  test('Admin can create concert, generate seats, update pricing, and delete when no bookings exist', async () => {
    const admin = await seedRoleUser(ROLES.ADMIN);

    const createRes = await request(app)
      .post('/api/v1/concerts')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Admin Test Rock Night',
        artist: 'The Testers',
        description: 'Live rock concert for admin workflow verification',
        venue: 'City Dome',
        city: 'Delhi',
        eventDate: new Date(Date.now() + 20 * 86400000).toISOString(),
        status: 'PUBLISHED'
      });

    expect(createRes.status).toBe(201);
    const concertId = createRes.body.data.concert._id;

    const layoutRes = await request(app)
      .post(`/api/v1/concerts/${concertId}/layout`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        sections: [
          { name: 'VIP', category: 'VIP', price: 6000, rows: 2, seatsPerRow: 10 },
          { name: 'GEN', category: 'GENERAL', price: 1500, rows: 3, seatsPerRow: 10 }
        ]
      });
    expect(layoutRes.status).toBe(201);
    expect(layoutRes.body.data.totalSeatsGenerated).toBe(50);

    const priceRes = await request(app)
      .patch(`/api/v1/concerts/${concertId}/pricing`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ category: 'VIP', price: 7500 });
    expect(priceRes.status).toBe(200);
    expect(priceRes.body.data.updatedAvailableSeats).toBe(20);

    const delRes = await request(app)
      .delete(`/api/v1/concerts/${concertId}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(delRes.status).toBe(200);
  });

  test('Super Admin can create admins, update platform settings, and inspect audit logs', async () => {
    const superAdmin = await seedRoleUser(ROLES.SUPER_ADMIN);

    const adminCreate = await request(app)
      .post('/api/v1/super-admin/admins')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({
        name: 'New Ops Admin',
        email: 'ops.admin@sonicpass.io',
        password: 'Password123!',
        role: 'ADMIN'
      });
    expect(adminCreate.status).toBe(201);
    expect(adminCreate.body.data.user.role).toBe('ADMIN');

    const settingsPatch = await request(app)
      .patch('/api/v1/super-admin/settings')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({
        maxSeatsPerBooking: 8,
        serviceFeePercent: 7.5
      });
    expect(settingsPatch.status).toBe(200);
    expect(settingsPatch.body.data.settings.maxSeatsPerBooking).toBe(8);

    const logsRes = await request(app)
      .get('/api/v1/super-admin/audit-logs')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.data.logs.length).toBeGreaterThanOrEqual(2);
    expect(await AuditLog.countDocuments()).toBeGreaterThanOrEqual(2);
  });
});
