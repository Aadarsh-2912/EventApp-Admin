const express = require('express');
const router = express.Router();
const { createOffer, getVendorOffers, getAllOffers } = require('../controllers/offerController');
const authMiddleware = require('../middlewares/authMiddleware');

// Protect all routes
router.use(authMiddleware);

// POST /api/offers - Create a new offer
router.post('/', createOffer);

// GET /api/offers - Get all offers created by the logged-in vendor
router.get('/', getVendorOffers);

// GET /api/offers/all - Get all offers across vendors (portal-wide)
router.get('/all', getAllOffers);

module.exports = router;
