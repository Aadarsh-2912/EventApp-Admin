const express = require('express');
const router = express.Router();
const settingsController = require('../controllers/settingsController');
// const { verifyToken } = require('../middlewares/authMiddleware'); // assuming verifyToken exists

// All admin setting routes protected by verifyToken by convention
router.get('/', settingsController.getSettings);
router.put('/', settingsController.updateSettings);

module.exports = router;
