const express = require('express');
const router = express.Router();
const multer = require('multer');
const { getVendorProfile, updateVendorProfile, updateProfileImage } = require('../controllers/vendorController');
const authMiddleware = require('../middlewares/authMiddleware');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

// Protect all routes
router.use(authMiddleware);

// GET /api/vendor/profile - Get logged-in vendor's details
router.get('/profile', getVendorProfile);

// PUT /api/portal/vendor/profile - Update logged-in vendor's details
router.put('/profile', updateVendorProfile);

// PATCH /api/portal/vendor/profile/image - Update profile image
router.patch('/profile/image', upload.single('profile_img'), updateProfileImage);

// POST /api/portal/vendor/logout - Logout current vendor
router.post('/logout', require('../controllers/vendorController').logoutVendor);

module.exports = router;
