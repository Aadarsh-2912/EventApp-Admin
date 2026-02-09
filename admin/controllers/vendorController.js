const { getFirestore } = require('../../vendor-reg/config/firebase');

const db = getFirestore();
const vendorsCollection = db.collection('vendors');

/**
 * Update vendor profile and service_status (Admin Only)
 * PUT /api/admin/vendors/:vendorId
 */
const updateVendorByAdmin = async (req, res) => {
    try {
        const { vendorId } = req.params;
        const updates = req.body;

        if (!vendorId) {
            return res.status(400).json({
                status: 'error',
                message: 'Vendor ID is required'
            });
        }

        const docRef = vendorsCollection.doc(vendorId);
        const doc = await docRef.get();

        if (!doc.exists) {
            return res.status(404).json({
                status: 'error',
                message: 'Vendor not found'
            });
        }

        // Admin can update most fields, including email and service_status, 
        // but phoneNumber is restricted as per requirement.
        const cleanUpdates = { ...updates };

        // Remove restricted fields
        delete cleanUpdates.phoneNumber;
        delete cleanUpdates.vendorId;
        delete cleanUpdates.authUid;

        // Ensure service_status is boolean if provided
        if (cleanUpdates.service_status !== undefined) {
            cleanUpdates.service_status = cleanUpdates.service_status === true || cleanUpdates.service_status === 'true';
        }

        // Add/Update timestamp
        cleanUpdates.updatedAt = new Date();

        await docRef.update(cleanUpdates);

        const updatedDoc = await docRef.get();
        const vendorData = updatedDoc.data();

        res.json({
            status: 'success',
            message: 'Vendor profile updated successfully by admin',
            data: {
                vendorId: updatedDoc.id,
                ...vendorData,
                dateOfBirth: vendorData.dateOfBirth?.toDate ? vendorData.dateOfBirth.toDate().toISOString() : vendorData.dateOfBirth,
                createdAt: vendorData.createdAt?.toDate ? vendorData.createdAt.toDate().toISOString() : vendorData.createdAt,
                updatedAt: vendorData.updatedAt?.toDate ? vendorData.updatedAt.toDate().toISOString() : vendorData.updatedAt
            }
        });

    } catch (error) {
        console.error('Admin vendor update failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to update vendor profile',
            error: error.message
        });
    }
};

module.exports = {
    updateVendorByAdmin
};
