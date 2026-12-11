const express = require('express');
const adminController = require('../controllers/adminController');
const { authenticate, authorizeRoles } = require('../middlewares/auth');

const router = express.Router();

router.use(authenticate, authorizeRoles('ADMIN', 'SUPER_ADMIN'));

router.get('/bookings', adminController.getAllBookings);
router.get('/users', adminController.listUsers);
router.patch('/users/:id/status', adminController.toggleUserActiveStatus);
router.get('/reports', adminController.getAdminReports);

module.exports = router;
