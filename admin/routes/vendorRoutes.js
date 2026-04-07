const express = require('express');
const router = express.Router();
const {
    getAllVendors,
    updateVendorByAdmin,
    getPendingVendors,
    getVendorByAdmin,
    approveVendor,
    rejectVendor,
    toggleVendorHold,
    deleteVendorByAdmin
} = require('../controllers/vendorController');

router.get('/', getAllVendors);
router.get('/pending', getPendingVendors);

router.patch('/:vendorId/approve', approveVendor);
router.patch('/:vendorId/reject', rejectVendor);
router.patch('/:vendorId/toggle-hold', toggleVendorHold);

router.get('/:vendorId', getVendorByAdmin);
router.put('/:vendorId', updateVendorByAdmin);
router.delete('/:vendorId', deleteVendorByAdmin);

module.exports = router;
