const express = require('express');
const router = express.Router();

const {
    getCustomerByAdmin,
    getCustomerBookingsByAdmin,
    getFullCustomerProfileByAdmin
} = require('../controllers/customerController');

// In production, protect these with admin auth middleware.

router.get('/:userId/full', getFullCustomerProfileByAdmin);
router.get('/:userId', getCustomerByAdmin);
router.get('/:userId/bookings', getCustomerBookingsByAdmin);

module.exports = router;

