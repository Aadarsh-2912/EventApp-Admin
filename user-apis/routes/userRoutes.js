const express = require('express');
const router = express.Router();

const userController = require('../controllers/userController');

const authMiddleware = require('../middlewares/authMiddleware');
const multer = require('multer');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

// Auth Routes (Legacy/Simple)
router.post('/signup', userController.signup);
router.post('/signin', userController.signin);

// Auth Routes (Vendor-Pattern/Two-Step)
router.post('/signup/initiate', upload.single('profileImage'), userController.signupInitiate);
router.post('/signup/verify', userController.signupVerify);
router.post('/login/initiate', userController.loginInitiate);
router.post('/login/verify', userController.loginVerify);

// Get user profile (Protected)
router.get('/profile', authMiddleware, userController.getUserProfile);

// Update Permissions (Protected)
router.patch('/permissions', authMiddleware, userController.updatePermissions);


module.exports = router;
