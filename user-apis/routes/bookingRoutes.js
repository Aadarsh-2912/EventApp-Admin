const express = require('express');
const router = express.Router();
const bookingController = require('../controllers/bookingController');
const authMiddleware = require('../middlewares/authMiddleware');

// Protect all booking routes
router.use(authMiddleware);

// Route to create a new booking (Universal: Single, Multi, or Append)
router.post('/', bookingController.createBooking);

// Route to cancel a booking or group of bookings
router.post('/cancel', bookingController.cancelBooking);

// Route to fetch current user's booking history
router.get('/history', bookingController.getUserBookingHistory);

// Route to fetch current user's payment history
router.get('/payments/history', bookingController.getUserPaymentHistory);

// Route to fetch bookings by group ID
router.get('/group/:groupId', bookingController.getBookingsByGroup);

// Route to initiate booking and get summary (pre-payment)
router.post('/initiate', bookingController.initiateBooking);

// Route to confirm payment
router.post('/confirm-payment', bookingController.confirmPayment);

// Route to download invoice for a booking
router.get('/:bookingId/invoice', bookingController.downloadInvoice);

// Route to get invoice download URL
router.get('/:bookingId/invoice/url', bookingController.getInvoiceUrl);

module.exports = router;
