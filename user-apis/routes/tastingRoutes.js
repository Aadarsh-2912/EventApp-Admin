const express = require('express');
const router = express.Router();
const bookingController = require('../controllers/bookingController');
const authMiddleware = require('../middlewares/authMiddleware');

// Protect all tasting routes
router.use(authMiddleware);

// POST /api/user/tasting/initiate - Initiate food tasting order and get Razorpay order
router.post('/initiate', bookingController.initiateTastingOrder);

// GET /api/user/tasting - Get all vendors' tasting menus (Upcoming events with trial menus)
router.get('/', bookingController.getAllTastingMenus);

// POST /api/user/tasting - Create food tasting order after successful payment
router.post('/', bookingController.createTastingOrder);

// POST /api/user/tasting/confirm-payment - Confirm payment for food tasting order
router.post('/confirm-payment', bookingController.confirmTastingPayment);

module.exports = router;

