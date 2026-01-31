const express = require('express');
const router = express.Router();

const userController = require('../controllers/userController');

// Auth Routes
router.post('/signup', userController.signup);
router.post('/signin', userController.signin);

// Get user profile
router.get('/profile', userController.getUserProfile);


module.exports = router;
