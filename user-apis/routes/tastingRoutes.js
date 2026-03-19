const express = require('express');
const router = express.Router();
const bookingController = require('../controllers/bookingController');
const authMiddleware = require('../middlewares/authMiddleware');

// Protect all tasting routes
router.use(authMiddleware);

// POST /api/user/tasting/initiate - Initiate food tasting order and get Razorpay order
router.post('/initiate', bookingController.initiateTastingOrder);

// POST /api/user/tasting - Create food tasting order after successful payment
router.post('/', bookingController.createTastingOrder);

module.exports = router;

