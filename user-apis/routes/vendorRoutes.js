const express = require('express');
const router = express.Router();
const vendorController = require('../controllers/vendorController');
const authMiddleware = require('../middlewares/authMiddleware');

// Protect all vendor lookup routes
router.use(authMiddleware);

// Get available vendors by service category
router.get('/available', vendorController.getVendorsByService);

// Get vendor details (Venue screen)
router.get('/:vendorId', vendorController.getVendorDetails);

// Get booking options for a vendor (Add-ons, Event types)
router.get('/:vendorId/booking-options', vendorController.getVendorBookingOptions);

// Get vendor menu (for Catering)
router.get('/:vendorId/menu', vendorController.getVendorMenu);

// Check availability
router.get('/:vendorId/availability', vendorController.checkAvailability);

// Reviews: create and fetch for a vendor
router.post('/:vendorId/reviews', vendorController.createVendorReview);
router.get('/:vendorId/reviews', vendorController.getVendorReviews);

module.exports = router;
