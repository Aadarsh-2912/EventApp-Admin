const express = require('express');
const router = express.Router();
const vendorController = require('../controllers/vendorController');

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

module.exports = router;
