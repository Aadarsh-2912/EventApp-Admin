const express = require('express');
const router = express.Router();
const {
    listBookingsForAdmin,
    getBookingGroupForAdmin,
    getBookingListFilters,
    getUpcomingBookings,
    listAllBookingsFlattened
} = require('../controllers/bookingController');

router.get('/all', listAllBookingsFlattened);
router.get('/filters', getBookingListFilters);
router.get('/', listBookingsForAdmin);
router.get('/group/:groupId', getBookingGroupForAdmin);
router.get('/upcoming', getUpcomingBookings);

module.exports = router;
