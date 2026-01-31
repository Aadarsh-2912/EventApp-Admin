const express = require('express');
const router = express.Router();
const bookingController = require('../controllers/bookingController');

// Route to create a new booking (full payload)
router.post('/', bookingController.createBooking);

// Route to confirm payment for a booking
router.post('/:bookingId/confirm-payment', bookingController.confirmPayment);

// Route to get booking details
router.get('/:bookingId', bookingController.getBooking);

module.exports = router;
