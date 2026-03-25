const express = require('express');
const router = express.Router();
const multer = require('multer');
const {
    getVendorProfile,
    updateVendorProfile,
    updateProfileImage,
    getPredefinedBanks,
    updateBankDetails,
    initiateAdvertise,
    confirmAdvertise,
    createVendorPackage,
    getVendorPackages,
    getVendorPayTrack,
    deleteVendorAccount,
    logoutVendor,
    updateFcmToken
} = require('../controllers/vendorController');
const authMiddleware = require('../middlewares/authMiddleware');
const { sendTestNotification } = require('../../utils/testNotifications');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

// Protect all routes
router.use(authMiddleware);

// GET /api/portal/vendor/profile - Get logged-in vendor's details
router.get('/profile', getVendorProfile);

// PUT /api/portal/vendor/profile - Update logged-in vendor's details
router.put('/profile', updateVendorProfile);

// DELETE /api/portal/vendor/profile - Delete vendor account
router.delete('/profile', deleteVendorAccount);

// PATCH /api/portal/vendor/profile/image - Update profile image
router.patch('/profile/image', upload.single('profile_img'), updateProfileImage);

// GET /api/portal/vendor/profile/bank/predefined - Get list of supported banks
router.get('/profile/bank/predefined', getPredefinedBanks);

// PATCH /api/portal/vendor/profile/bank - Update bank details
router.patch('/profile/bank', updateBankDetails);

// POST /api/portal/vendor/advertise - Enable advertise (Step 1: Create Order)
router.post('/advertise', initiateAdvertise);

// POST /api/portal/vendor/advertise/confirm - Confirm advertisement payment (Step 2: Verify)
router.post('/advertise/confirm', confirmAdvertise);

// POST /api/portal/vendor/packages - Create a new package
router.post('/packages', createVendorPackage);

// GET /api/portal/vendor/packages - Get all packages for logged-in vendor
router.get('/packages', getVendorPackages);

// GET /api/portal/vendor/paytrack - Get vendor's payment history (PayTrack)
router.get('/paytrack', getVendorPayTrack);

// Update FCM Token (Protected)
router.patch('/fcm-token', updateFcmToken);

// Test Notification (Protected)
router.post('/test-notification', sendTestNotification);

// POST /api/portal/vendor/logout - Logout current vendor
router.post('/logout', logoutVendor);

module.exports = router;
