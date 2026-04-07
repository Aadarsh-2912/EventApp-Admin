const { getFirestore } = require('../../vendor-reg/config/firebase');

const db = getFirestore();

const formatDisplayDate = (isoDateStr) => {
    if (!isoDateStr || typeof isoDateStr !== 'string') return null;
    const [y, m, d] = isoDateStr.split('-').map(Number);
    if (!y || !m || !d) return isoDateStr;
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
};

const extractLocation = (booking) => {
    const key = Object.keys(booking).find((k) => k.endsWith('Details'));
    if (!key || !booking[key]) return null;
    const det = booking[key];
    return (
        det.venueAddress ||
        det.address ||
        det.deliveryAddress ||
        (det.businessAddress && det.businessAddress.address) ||
        det.venueName ||
        null
    );
};

const shortBookingId = (id) => {
    if (!id || id.length < 8) return id;
    return `${id.slice(0, 3)}-${id.slice(3, 6)}-${id.slice(6, 8)}`;
};

const { resolveVendorName } = require('../utils/upcomingBookingsTable');

/**
 * GET /api/admin/customers/:userId
 * Basic customer profile card for the Customer Details screen.
 */
const getCustomerByAdmin = async (req, res) => {
    try {
        const { userId } = req.params;
        if (!userId) {
            return res.status(400).json({ status: 'error', message: 'User ID is required' });
        }

        const doc = await db.collection('users').doc(userId).get();
        const data = doc.exists ? doc.data() : null;

        res.json({
            status: 'success',
            data: {
                userId: userId,
                name: data ? (data.name || data.displayName || 'Customer') : 'Missing User Profile',
                phoneNumber: data ? (data.phoneNumber || null) : null,
                email: data ? (data.email || null) : null,
                profileImage: data ? (data.profileImage || data.profile_img || null) : null,
                createdAt: data ? data.createdAt : null,
                updatedAt: data ? data.updatedAt : null,
                isMissing: !doc.exists
            }
        });
    } catch (error) {
        console.error('Admin getCustomerByAdmin failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch customer',
            error: error.message
        });
    }
};

/**
 * GET /api/admin/customers/:userId/bookings
 * All bookings for a customer, used for the table in the Customer Details screen.
 */
const getCustomerBookingsByAdmin = async (req, res) => {
    try {
        const { userId } = req.params;
        if (!userId) {
            return res.status(400).json({ status: 'error', message: 'User ID is required' });
        }

        const snap = await db
            .collection('bookings')
            .where('userId', '==', userId)
            .get();

        if (snap.empty) {
            return res.json({
                status: 'success',
                count: 0,
                data: []
            });
        }

        const rows = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

        const vendorIds = [
            ...new Set(rows.map((b) => b.vendorId).filter(Boolean))
        ];
        const vendorDocs = await Promise.all(
            vendorIds.map((vid) => db.collection('vendors').doc(vid).get())
        );
        const vendorNameById = {};
        vendorDocs.forEach((doc) => {
            if (doc.exists) {
                const v = doc.data();
                vendorNameById[doc.id] = v.businessName || v.name || 'Vendor';
            }
        });

        const data = rows
            .sort((a, b) => {
                const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                return tb - ta;
            })
            .map((b) => ({
                bookingId: shortBookingId(b.bookingGroupId || b.id),
                bookingGroupId: b.bookingGroupId || b.id,
                rawBookingId: b.id,
                date: b.eventDate || null,
                dateDisplay: formatDisplayDate(b.eventDate || ''),
                eventType: b.eventType || null,
                service: b.category || null,
                vendor: b.vendorId ? vendorNameById[b.vendorId] || 'Vendor' : null,
                location: extractLocation(b),
                status: b.status || null
            }));

        res.json({
            status: 'success',
            count: data.length,
            data
        });
    } catch (error) {
        console.error('Admin getCustomerBookingsByAdmin failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch customer bookings',
            error: error.message
        });
    }
};

/**
 * GET /api/admin/customers/:userId/full
 * Combined API for the Customer Details screen that gets all details and all bookings at once.
 */
const getFullCustomerProfileByAdmin = async (req, res) => {
    try {
        const { userId } = req.params;
        if (!userId) {
            return res.status(400).json({ status: 'error', message: 'User ID is required' });
        }

        const doc = await db.collection('users').doc(userId).get();
        const userData = doc.exists ? doc.data() : null;

        const profile = {
            userId: userId,
            name: userData ? (userData.name || userData.displayName || 'Customer') : 'Missing User Profile',
            phoneNumber: userData ? (userData.phoneNumber || null) : null,
            email: userData ? (userData.email || null) : null,
            profileImage: userData ? (userData.profileImage || userData.profile_img || null) : null,
            createdAt: userData ? userData.createdAt : null,
            updatedAt: userData ? userData.updatedAt : null,
            isMissing: !doc.exists
        };

        const snap = await db.collection('bookings').where('userId', '==', userId).get();
        const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

        const vendorIds = [...new Set(rows.map((b) => b.vendorId).filter(Boolean))];
        const vendorDocs = await Promise.all(
            vendorIds.map((vid) => db.collection('vendors').doc(vid).get())
        );
        const vendorNameById = {};
        vendorDocs.forEach((vdoc) => {
            if (vdoc.exists) {
                const v = vdoc.data();
                vendorNameById[vdoc.id] = v.businessName || v.name || 'Vendor';
            }
        });

        const bookings = rows
            .sort((a, b) => {
                const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                return tb - ta;
            })
            .map((b) => ({
                bookingId: shortBookingId(b.bookingGroupId || b.id),
                bookingGroupId: b.bookingGroupId || b.id,
                rawBookingId: b.id,
                date: b.eventDate || null,
                dateDisplay: formatDisplayDate(b.eventDate || ''),
                eventType: b.eventType || null,
                service: b.category || null,
                vendor: resolveVendorName(b, vendorNameById),
                location: extractLocation(b),
                status: b.status || null
            }));

        res.json({
            status: 'success',
            data: {
                profile,
                bookings,
                bookingsCount: bookings.length
            }
        });

    } catch (error) {
        console.error('Admin getFullCustomerProfileByAdmin failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch full customer profile',
            error: error.message
        });
    }
};

module.exports = {
    getCustomerByAdmin,
    getCustomerBookingsByAdmin,
    getFullCustomerProfileByAdmin
};

