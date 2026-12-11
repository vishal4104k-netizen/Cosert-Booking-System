const express = require('express');
const { z } = require('zod');
const superAdminController = require('../controllers/superAdminController');
const { authenticate, authorizeRoles } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');

const router = express.Router();

router.use(authenticate, authorizeRoles('SUPER_ADMIN'));

const createAdminSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(6).max(128),
  role: z.enum(['ADMIN', 'SUPER_ADMIN']).optional(),
  permissions: z.array(z.string()).optional()
});

router.post('/admins', validate(createAdminSchema), superAdminController.createAdminUser);
router.patch('/users/:id/role', superAdminController.updateUserRoleAndPermissions);
router.get('/audit-logs', superAdminController.getAuditLogs);
router.get('/settings', superAdminController.getSettings);
router.patch('/settings', superAdminController.patchSettings);
router.get('/reports/system', superAdminController.getSystemReports);

module.exports = router;
