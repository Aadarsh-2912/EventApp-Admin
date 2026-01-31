const express = require('express');
const router = express.Router();
const { getVendorBookings, getBookingDetails, getVendorBookedDates } = require('../controllers/bookingController');
const authMiddleware = require('../middlewares/authMiddleware');

// Protect all routes
router.use(authMiddleware);

// GET /api/bookings - Fetch logged-in vendor's bookings
router.get('/', getVendorBookings);

// GET /api/bookings/booked-dates - Fetch just the dates vendor is booked
router.get('/booked-dates', getVendorBookedDates);

// GET /api/bookings/:id - Fetch details of a specific booking
router.get('/:id', getBookingDetails);

module.exports = router;
