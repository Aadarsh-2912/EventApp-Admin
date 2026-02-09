const express = require('express');
const router = express.Router();
const { getVendorProfile, updateVendorProfile } = require('../controllers/vendorController');
const authMiddleware = require('../middlewares/authMiddleware');

// Protect all routes
router.use(authMiddleware);

// GET /api/vendor/profile - Get logged-in vendor's details
router.get('/profile', getVendorProfile);

// PUT /api/portal/vendor/profile - Update logged-in vendor's details
router.put('/profile', updateVendorProfile);

// POST /api/portal/vendor/logout - Logout current vendor
router.post('/logout', require('../controllers/vendorController').logoutVendor);

module.exports = router;
