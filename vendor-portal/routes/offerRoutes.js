const express = require('express');
const router = express.Router();
const { createOffer, getVendorOffers } = require('../controllers/offerController');
const authMiddleware = require('../middlewares/authMiddleware');

// Protect all routes
router.use(authMiddleware);

// POST /api/offers - Create a new offer
router.post('/', createOffer);

// GET /api/offers - Get all offers created by the logged-in vendor
router.get('/', getVendorOffers);

module.exports = router;
