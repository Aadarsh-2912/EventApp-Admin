const { getFirestore, getAdmin } = require('../../vendor-reg/config/firebase');

const db = getFirestore();
const admin = getAdmin();
const vendorsCollection = db.collection('vendors');

const formatVendorTimestamps = (vendorData) => ({
    ...vendorData,
    dateOfBirth: vendorData.dateOfBirth?.toDate
        ? vendorData.dateOfBirth.toDate().toISOString()
        : vendorData.dateOfBirth,
    createdAt: vendorData.createdAt?.toDate
        ? vendorData.createdAt.toDate().toISOString()
        : vendorData.createdAt,
    updatedAt: vendorData.updatedAt?.toDate
        ? vendorData.updatedAt.toDate().toISOString()
        : vendorData.updatedAt
});

/**
 * GET /api/admin/vendors/pending
 * Vendors who finished onboarding but are not yet approved (service_status false), excluding rejected.
 */
const getPendingVendors = async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
        const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

        const snapshot = await vendorsCollection.where('service_status', '==', false).get();

        const pending = [];
        snapshot.forEach((doc) => {
            const data = doc.data();
            if (data.adminRejected === true) return;
            if (data.is_onboarded !== true) return;
            pending.push({
                vendorId: doc.id,
                vendorName: data.businessName || data.name || 'Unnamed',
                category: data.service || null,
                email: data.email || null,
                phoneNumber: data.phoneNumber || null,
                adminVerified: data.adminVerified || false,
                createdAt: data.createdAt,
                updatedAt: data.updatedAt
            });
        });

        pending.sort((a, b) => {
            const ta = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : 0;
            const tb = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : 0;
            return tb - ta;
        });

        const slice = pending.slice(offset, offset + limit);

        res.json({
            status: 'success',
            count: slice.length,
            totalPending: pending.length,
            offset,
            limit,
            data: slice
        });
    } catch (error) {
        console.error('Admin getPendingVendors failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to list pending vendors',
            error: error.message
        });
    }
};

/**
 * GET /api/admin/vendors/:vendorId
 */
const getVendorByAdmin = async (req, res) => {
    try {
        const { vendorId } = req.params;
        if (!vendorId) {
            return res.status(400).json({ status: 'error', message: 'Vendor ID is required' });
        }

        const doc = await vendorsCollection.doc(vendorId).get();
        if (!doc.exists) {
            return res.status(404).json({ status: 'error', message: 'Vendor not found' });
        }

        const vendorData = doc.data();
        res.json({
            status: 'success',
            data: {
                vendorId: doc.id,
                ...formatVendorTimestamps(vendorData)
            }
        });
    } catch (error) {
        console.error('Admin getVendorByAdmin failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch vendor',
            error: error.message
        });
    }
};

/**
 * PATCH /api/admin/vendors/:vendorId/approve
 */
const approveVendor = async (req, res) => {
    try {
        const { vendorId } = req.params;
        if (!vendorId) {
            return res.status(400).json({ status: 'error', message: 'Vendor ID is required' });
        }

        const docRef = vendorsCollection.doc(vendorId);
        const doc = await docRef.get();
        if (!doc.exists) {
            return res.status(404).json({ status: 'error', message: 'Vendor not found' });
        }

        await docRef.update({
            service_status: true,
            adminVerified: true,
            adminRejected: false,
            adminRejectedReason: null,
            updatedAt: new Date()
        });

        const updatedDoc = await docRef.get();
        const vendorData = updatedDoc.data();

        res.json({
            status: 'success',
            message: 'Vendor approved',
            data: {
                vendorId: updatedDoc.id,
                ...formatVendorTimestamps(vendorData)
            }
        });
    } catch (error) {
        console.error('Admin approveVendor failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to approve vendor',
            error: error.message
        });
    }
};

/**
 * PATCH /api/admin/vendors/:vendorId/reject
 */
const rejectVendor = async (req, res) => {
    try {
        const { vendorId } = req.params;
        const { reason } = req.body || {};

        if (!vendorId) {
            return res.status(400).json({ status: 'error', message: 'Vendor ID is required' });
        }

        const docRef = vendorsCollection.doc(vendorId);
        const doc = await docRef.get();
        if (!doc.exists) {
            return res.status(404).json({ status: 'error', message: 'Vendor not found' });
        }

        await docRef.update({
            service_status: false,
            adminVerified: false,
            adminRejected: true,
            adminRejectedReason: typeof reason === 'string' ? reason : '',
            updatedAt: new Date()
        });

        const updatedDoc = await docRef.get();
        const vendorData = updatedDoc.data();

        res.json({
            status: 'success',
            message: 'Vendor rejected',
            data: {
                vendorId: updatedDoc.id,
                ...formatVendorTimestamps(vendorData)
            }
        });
    } catch (error) {
        console.error('Admin rejectVendor failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to reject vendor',
            error: error.message
        });
    }
};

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
                ...formatVendorTimestamps(vendorData)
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

/**
 * GET /api/admin/vendors
 * Lists all vendors with stats: total/canceled bookings, etc.
 */
const getAllVendors = async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
        const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

        const [vendorsSnap, bookingsSnap] = await Promise.all([
            vendorsCollection.get(),
            db.collection('bookings').get()
        ]);

        const vendorDocs = vendorsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
        const bookingDocs = bookingsSnap.docs.map((doc) => doc.data());

        // Aggregate booking stats per vendor
        const statsByVendor = {};
        bookingDocs.forEach((b) => {
            const vid = b.vendorId;
            if (!vid) return;
            if (!statsByVendor[vid]) {
                statsByVendor[vid] = { total: 0, canceled: 0 };
            }
            statsByVendor[vid].total += 1;
            if (b.status === 'Canceled' || b.status === 'Cancelled') {
                statsByVendor[vid].canceled += 1;
            }
        });

        const list = vendorDocs.map((v) => {
            const stats = statsByVendor[v.id] || { total: 0, canceled: 0 };
            return {
                vendorId: v.id,
                vendorName: v.businessName || v.name || 'Unnamed',
                service: v.service || v.category || '—',
                contact: v.phoneNumber || '—',
                location: v.businessAddress?.address || v.location || v.businessAddress?.city || '—',
                totalBookings: stats.total,
                canceledBookings: stats.canceled,
                serviceStatus: v.service_status || false,
                adminVerified: v.adminVerified || false,
                isOnHold: v.isOnHold || false,
                createdAt: v.createdAt
            };
        });

        // Optional: sorting if needed (e.g. by newness)
        list.sort((a, b) => {
            const ta = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : 0;
            const tb = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : 0;
            return tb - ta;
        });

        const paged = list.slice(offset, offset + limit);

        res.json({
            status: 'success',
            count: paged.length,
            total: list.length,
            offset,
            limit,
            data: paged
        });
    } catch (error) {
        console.error('Admin getAllVendors failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to list vendors',
            error: error.message
        });
    }
};

/**
 * PATCH /api/admin/vendors/:vendorId/toggle-hold
 * "Put on hold" or "Resume" vendor. Disables/Enables Firebase Auth account and sets Firestore flag.
 */
const toggleVendorHold = async (req, res) => {
    try {
        const { vendorId } = req.params;
        if (!vendorId) {
            return res.status(400).json({ status: 'error', message: 'Vendor ID is required' });
        }

        const docRef = vendorsCollection.doc(vendorId);
        const doc = await docRef.get();
        if (!doc.exists) {
            return res.status(404).json({ status: 'error', message: 'Vendor not found' });
        }

        const data = doc.data();
        const currentHold = data.isOnHold || false;
        const newHold = !currentHold;

        // Update Firestore
        await docRef.update({
            isOnHold: newHold,
            updatedAt: new Date()
        });

        // Sync with Firebase Auth disabled state if authUid exists
        if (data.authUid) {
            try {
                await admin.auth().updateUser(data.authUid, { disabled: newHold });
            } catch (firebaseError) {
                console.warn(`Failed to sync disabled state for authUid ${data.authUid}:`, firebaseError.message);
                // We proceed since the database flag is set
            }
        }

        res.json({
            status: 'success',
            message: newHold ? 'Vendor put on hold' : 'Vendor hold released',
            data: {
                vendorId: doc.id,
                isOnHold: newHold
            }
        });
    } catch (error) {
        console.error('Admin toggleVendorHold failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to toggle vendor hold status',
            error: error.message
        });
    }
};

/**
 * DELETE /api/admin/vendors/:vendorId
 * Permanently deletes the vendor document.
 */
const deleteVendorByAdmin = async (req, res) => {
    try {
        const { vendorId } = req.params;
        if (!vendorId) {
            return res.status(400).json({ status: 'error', message: 'Vendor ID is required' });
        }

        const docRef = vendorsCollection.doc(vendorId);
        const doc = await docRef.get();
        if (!doc.exists) {
            return res.status(404).json({ status: 'error', message: 'Vendor not found' });
        }

        const data = doc.data();

        // Optional: Delete Firebase Auth user as well? 
        // User asked to "delete it from the vendors table". 
        // I'll stick to deleting the document unless explicitly asked to purge auth.
        await docRef.delete();

        res.json({
            status: 'success',
            message: 'Vendor deleted successfully'
        });
    } catch (error) {
        console.error('Admin deleteVendorByAdmin failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to delete vendor',
            error: error.message
        });
    }
};

module.exports = {
    getAllVendors,
    updateVendorByAdmin,
    getPendingVendors,
    getVendorByAdmin,
    approveVendor,
    rejectVendor,
    toggleVendorHold,
    deleteVendorByAdmin
};
