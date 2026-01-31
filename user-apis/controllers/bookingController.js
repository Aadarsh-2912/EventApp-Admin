const { getFirestore } = require('../config/firebase');

// START: Helper to calculate total (Simplified for now)
// In a real app, this would fetch fresh prices from the Vendor collection to prevent frontend manipulation
const calculateOrderDetails = (data) => {
    let subtotal = 0;

    // Iterate through serviceDetails to sum up totalAmount
    if (data.serviceDetails) {
        Object.values(data.serviceDetails).forEach(service => {
            if (service.totalAmount) {
                subtotal += Number(service.totalAmount);
            }
        });
    }

    // Example tax logic (18% GST)
    const gstRate = 0.18;
    const gstAmount = Math.round(subtotal * gstRate);
    const platformFee = 100; // Fixed platform fee example
    const grandTotal = subtotal + gstAmount + platformFee;

    return {
        subtotal,
        gstAmount,
        platformFee,
        grandTotal
    };
};
// END: Helper

const createBooking = async (req, res) => {
    try {
        const db = getFirestore();
        const {
            userId,
            category,
            services,
            serviceDetails,
            eventDate,
            eventTime,
            guestCount,
            budget,
            religion,
            paymentDetails // New field: { updateId, status, amount }
        } = req.body;

        // validation
        if (!userId || !category || !services || !eventDate) {
            return res.status(400).json({ error: 'Missing required booking fields (userId, category, services, eventDate)' });
        }

        // Calculate final amounts server-side to ensure integrity
        const { subtotal, gstAmount, platformFee, grandTotal } = calculateOrderDetails(req.body);

        const bookingData = {
            userId,
            category,
            services,
            serviceDetails: serviceDetails || {},
            eventDate,
            eventTime,
            guestCount,
            budget,
            religion,
            pricing: {
                subtotal,
                gst: gstAmount,
                platformFee,
                totalAmount: grandTotal
            },
            paymentStatus: paymentDetails ? paymentDetails.status : 'pending',
            paymentDetails: paymentDetails || null,
            status: paymentDetails && paymentDetails.status === 'success' ? 'confirmed' : 'pending',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        const docRef = await db.collection('bookings').add(bookingData);

        res.status(201).json({
            message: 'Booking created successfully',
            bookingId: docRef.id,
            data: { id: docRef.id, ...bookingData }
        });

    } catch (error) {
        console.error('Error in createBooking:', error);
        res.status(500).json({ error: 'Internal server error', details: error.message });
    }
};

const getBooking = async (req, res) => {
    try {
        const db = getFirestore();
        const { bookingId } = req.params;

        if (!bookingId) {
            return res.status(400).json({ error: 'Booking ID is required' });
        }

        const doc = await db.collection('bookings').doc(bookingId).get();

        if (!doc.exists) {
            return res.status(404).json({ error: 'Booking not found' });
        }

        res.status(200).json({ id: doc.id, ...doc.data() });

    } catch (error) {
        console.error('Error getting booking:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// New: Confirm Payment (if updating an existing pending booking or just testing)
const confirmPayment = async (req, res) => {
    try {
        const db = getFirestore();
        const { bookingId } = req.params;
        const { paymentId, status } = req.body;

        if (!bookingId || !paymentId) {
            return res.status(400).json({ error: 'Booking ID and Payment ID are required' });
        }

        await db.collection('bookings').doc(bookingId).update({
            paymentStatus: status || 'success',
            'paymentDetails.transactionId': paymentId,
            status: 'confirmed', // Update main status to confirmed
            updatedAt: new Date().toISOString()
        });

        res.status(200).json({ message: 'Payment confirmed and booking finalized' });

    } catch (error) {
        console.error('Error confirming payment:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

module.exports = {
    createBooking,
    getBooking,
    confirmPayment
};
