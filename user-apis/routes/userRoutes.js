const express = require('express');
const router = express.Router();

const userController = require('../controllers/userController');

const authMiddleware = require('../middlewares/authMiddleware');
const { sendTestNotification } = require('../../utils/testNotifications');
const multer = require('multer');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

// Auth Routes (Vendor-Pattern/Two-Step)
router.post('/signup/initiate', upload.single('profileImage'), userController.signupInitiate);
router.post('/signup/verify', userController.signupVerify);
router.post('/login/initiate', userController.loginInitiate);
router.post('/login', userController.login);

// Logout (Protected)
router.post('/logout', authMiddleware, userController.logoutUser);

// Get user profile (Protected)
router.get('/profile', authMiddleware, userController.getUserProfile);

// Update FCM Token (Protected)
router.patch('/fcm-token', authMiddleware, userController.updateFcmToken);

// Test Notification (Protected)
router.post('/test-notification', authMiddleware, sendTestNotification);

// Update Permissions (Protected)
router.patch('/permissions', authMiddleware, userController.updatePermissions);

// DELETE /api/user/profile - Delete user account (Protected)
router.delete('/profile', authMiddleware, userController.deleteUserAccount);

// GET /api/user/reviews - Get current user's reviews (Protected)
router.get('/reviews', authMiddleware, userController.getUserReviews);

// DELETE /api/user/reviews/:reviewId - Delete user's review (Protected)
router.delete('/reviews/:reviewId', authMiddleware, userController.deleteReview);

module.exports = router;
