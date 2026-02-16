const { getFirestore } = require('../config/firebase');

const db = getFirestore();
const bookingsCollection = db.collection('bookings');

const getVendorBookings = async (req, res) => {
    try {
        const { uid } = req.user;

        if (!uid) {
            return res.status(401).json({
                status: 'error',
                message: 'Unauthorized: No vendor ID found in token'
            });
        }

        // Query bookings where this vendor's ID is present in the vendorIds array
        const snapshot = await bookingsCollection
            .where('vendorIds', 'array-contains', uid)
            .get();

        const bookings = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        // Sort by createdAt descending (most recent first)
        bookings.sort((a, b) => {
            const dateA = a.createdAt ? new Date(a.createdAt) : 0;
            const dateB = b.createdAt ? new Date(b.createdAt) : 0;
            return dateB - dateA;
        });

        res.status(200).json({
            status: 'success',
            count: bookings.length,
            data: bookings
        });
    } catch (error) {
        console.error('Error fetching vendor bookings:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch bookings',
            error: error.message
        });
    }
};

const getUpcomingVendorBookings = async (req, res) => {
    try {
        const { uid } = req.user;

        if (!uid) {
            return res.status(401).json({
                status: 'error',
                message: 'Unauthorized: No vendor ID found in token'
            });
        }

        // Fetch all bookings for the vendor (filtering in-memory to avoid index requirements)
        const snapshot = await bookingsCollection
            .where('vendorIds', 'array-contains', uid)
            .get();

        const today = new Date().toISOString().split('T')[0]; // "YYYY-MM-DD"

        const upcomingBookings = snapshot.docs
            .map(doc => ({
                id: doc.id,
                ...doc.data()
            }))
            .filter(booking => {
                // Return true if eventDate is today or in the future
                return booking.eventDate && booking.eventDate >= today;
            });

        // Sort by eventDate ascending (soonest first)
        upcomingBookings.sort((a, b) => {
            if (a.eventDate < b.eventDate) return -1;
            if (a.eventDate > b.eventDate) return 1;
            return 0;
        });

        res.status(200).json({
            status: 'success',
            count: upcomingBookings.length,
            data: upcomingBookings
        });
    } catch (error) {
        console.error('Error fetching upcoming vendor bookings:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch upcoming bookings',
            error: error.message
        });
    }
};

module.exports = {
    getVendorBookings,
    getUpcomingVendorBookings
};
