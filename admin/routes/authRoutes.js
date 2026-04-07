const express = require('express');
const router = express.Router();
const { adminLoginHandler, adminMeHandler, adminAuthMiddleware } = require('../middlewares/adminAuth');

// POST /api/admin/auth/login - Admin login to obtain token
router.post('/login', adminLoginHandler);

// GET /api/admin/auth/me - Verify session and get user info
router.get('/me', adminAuthMiddleware, adminMeHandler);

module.exports = router;

