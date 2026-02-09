const express = require('express');
const router = express.Router();
const { updateVendorByAdmin } = require('../controllers/vendorController');

// For now, no authentication is applied to admin routes as per minimal requirement, 
// but in a real scenario, this should be protected by verifyToken and a role check.

// PUT /api/admin/vendors/:vendorId - Update vendor profile and status
router.put('/:vendorId', updateVendorByAdmin);

module.exports = router;
