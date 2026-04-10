const express = require('express');
const router = express.Router();
const {
    createOffer,
    getActiveOffers,
    deleteOffer
} = require('../controllers/offerController');
// POST /api/admin/offers - Admin creates an offer for a vendor
router.post('/', createOffer);

// GET /api/admin/offers/active - Get all active offers
router.get('/active', getActiveOffers);

// DELETE /api/admin/offers/:offerId - Delete an offer
router.delete('/:offerId', deleteOffer);

module.exports = router;
