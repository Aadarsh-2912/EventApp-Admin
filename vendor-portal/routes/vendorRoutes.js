const express = require('express');
const router = express.Router();
const { getVendorProfile, updateVendorProfile } = require('../controllers/vendorController');
const authMiddleware = require('../middlewares/authMiddleware');

// Protect all routes
router.use(authMiddleware);

// GET /api/vendor/profile - Get logged-in vendor's details
router.get('/profile', getVendorProfile);

// PUT /api/vendor/profile - Update logged-in vendor's details
router.put('/profile', updateVendorProfile);

module.exports = router;
