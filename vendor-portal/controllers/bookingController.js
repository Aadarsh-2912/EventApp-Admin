const { getFirestore } = require('../config/firebase');

const db = getFirestore();
const bookingsCollection = db.collection('bookings');

const getVendorBookings = async (req, res) => {
    try {
        const { uid } = req.user; // Vendor's UID from auth token

        const snapshot = await bookingsCollection
            .where('vendorId', '==', uid)
            .get();

        if (snapshot.empty) {
            return res.json({
                status: 'success',
                data: [],
                message: 'No bookings found for this vendor.'
            });
        }

        const bookings = snapshot.docs.map(doc => {
            const data = doc.data();
            return {
                id: doc.id,
                ...data,
                // Format timestamps if needed
                createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : data.createdAt,
                date: data.date?.toDate ? data.date.toDate().toISOString() : data.date,
            };
        });

        // Sort in-memory to avoid requiring a composite index
        bookings.sort((a, b) => {
            const dateA = a.createdAt ? new Date(a.createdAt) : 0;
            const dateB = b.createdAt ? new Date(b.createdAt) : 0;
            return dateB - dateA;
        });

        res.json({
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


const getBookingDetails = async (req, res) => {
    try {
        const { uid } = req.user;
        const { id } = req.params;

        const doc = await bookingsCollection.doc(id).get();

        if (!doc.exists) {
            return res.status(404).json({
                status: 'error',
                message: 'Booking not found'
            });
        }

        const bookingData = doc.data();

        // Security check: Ensure the booking belongs to the requesting vendor
        if (bookingData.vendorId !== uid) {
            return res.status(403).json({
                status: 'error',
                message: 'Access denied. You can only view your own bookings.'
            });
        }

        const booking = {
            id: doc.id,
            ...bookingData,
            createdAt: bookingData.createdAt?.toDate ? bookingData.createdAt.toDate().toISOString() : bookingData.createdAt,
            date: bookingData.date?.toDate ? bookingData.date.toDate().toISOString() : bookingData.date,
        };

        res.json({
            status: 'success',
            data: booking
        });

    } catch (error) {
        console.error('Error fetching booking details:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch booking details',
            error: error.message
        });
    }
};


const getVendorBookedDates = async (req, res) => {
    try {
        const { uid } = req.user; // Vendor's UID from auth token

        // Query for bookings that are confirmed or partially paid (assuming these block the calendar)
        // You might want to adjust the status check based on your specific business logic
        const snapshot = await bookingsCollection
            .where('vendorId', '==', uid)
            .get();

        if (snapshot.empty) {
            return res.json({
                status: 'success',
                data: [],
                message: 'No booked dates found.'
            });
        }

        const bookedDates = [];

        snapshot.forEach(doc => {
            const data = doc.data();
            // Assuming 'status' field exists. If not, remove filter or adjust logical check.
            // We typically only care about confirmed/active bookings for "booked dates"
            // If the user wants ALL history, we can remove the status check.
            // For now, let's include all non-cancelled bookings as "dates to show"
            if (data.status !== 'cancelled' && data.status !== 'rejected') {
                if (data.date) {
                    // Normalize date to string (ISO YYYY-MM-DD) for easier frontend consumption
                    let dateStr;
                    if (typeof data.date.toDate === 'function') {
                        dateStr = data.date.toDate().toISOString().split('T')[0];
                    } else if (typeof data.date === 'string') {
                        dateStr = data.date.split('T')[0];
                    }

                    if (dateStr) {
                        bookedDates.push({
                            date: dateStr,
                            bookingId: doc.id,
                            status: data.status,
                            eventName: data.eventName || 'Event' // Optional context
                        });
                    }
                }
            }
        });

        res.json({
            status: 'success',
            count: bookedDates.length,
            data: bookedDates
        });

    } catch (error) {
        console.error('Error fetching booked dates:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch booked dates',
            error: error.message
        });
    }
};

module.exports = {
    getVendorBookings,
    getBookingDetails,
    getVendorBookedDates
};
