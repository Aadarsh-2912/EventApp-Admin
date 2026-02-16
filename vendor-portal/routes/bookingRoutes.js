const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const bookingController = require('../controllers/bookingController');

// Protect all booking routes
router.use(authMiddleware);

// Route to fetch all bookings for the logged-in vendor
router.get('/', bookingController.getVendorBookings);

// Route to fetch upcoming (future) bookings for the logged-in vendor
router.get('/upcoming', bookingController.getUpcomingVendorBookings);

module.exports = router;
