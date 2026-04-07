const express = require('express');
const router = express.Router();
const {
    getDashboardStats,
    getBookingTrend,
    getDashboardUpcomingBookings
} = require('../controllers/dashboardController');

router.get('/stats', getDashboardStats);
router.get('/booking-trend', getBookingTrend);
router.get('/upcoming-bookings', getDashboardUpcomingBookings);

module.exports = router;
