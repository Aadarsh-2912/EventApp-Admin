const express = require('express');
const router = express.Router();

const userController = require('../controllers/userController');

const authMiddleware = require('../middlewares/authMiddleware');

// Auth Routes
router.post('/signup', userController.signup);
router.post('/signin', userController.signin);

// Get user profile (Protected)
router.get('/profile', authMiddleware, userController.getUserProfile);


module.exports = router;
