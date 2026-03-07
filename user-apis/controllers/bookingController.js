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

        // Extract vendorIds from serviceDetails for easier querying by vendor portal
        const vendorIds = [];
        if (serviceDetails) {
            Object.values(serviceDetails).forEach(service => {
                if (service.vendorId && !vendorIds.includes(service.vendorId)) {
                    vendorIds.push(service.vendorId);
                }
            });
        }

        const fs = require('fs');
        const logMsg = `\n[${new Date().toISOString()}] Creating booking. Vendor IDs: ${JSON.stringify(vendorIds)}, User ID: ${userId || req.user.uid}\n`;
        fs.appendFileSync('booking_debug.log', logMsg);

        const bookingData = {
            userId: userId || req.user.uid,
            vendorId: vendorIds.length > 0 ? vendorIds[0] : null,
            vendorIds: vendorIds,
            category,
            services,
            serviceDetails: serviceDetails || {},
            eventDate,
            eventTime,
            guestCount,
            budget,
            religion,
            pricing: {
                subtotal: subtotal,
                gst: gstAmount,
                platformFee: platformFee,
                totalAmount: grandTotal
            },
            paymentStatus: paymentDetails ? paymentDetails.status : 'pending',
            paymentDetails: paymentDetails || null,
            status: paymentDetails && paymentDetails.status === 'success' ? 'confirmed' : 'pending',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        console.log(`[Debug] Final bookingData to save:`, JSON.stringify({
            vendorId: bookingData.vendorId,
            vendorIds: bookingData.vendorIds,
            userId: bookingData.userId
        }));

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

const confirmPayment = async (req, res) => {
    try {
        const db = getFirestore();
        const { bookingId } = req.params;
        const { paymentDetails } = req.body;

        if (!bookingId) {
            return res.status(400).json({ error: 'Missing bookingId' });
        }

        const bookingRef = db.collection('bookings').doc(bookingId);
        const bookingDoc = await bookingRef.get();

        if (!bookingDoc.exists) {
            return res.status(404).json({ error: 'Booking not found' });
        }

        await bookingRef.update({
            paymentStatus: 'success',
            paymentDetails: paymentDetails || null,
            status: 'confirmed',
            updatedAt: new Date().toISOString()
        });

        res.json({
            status: 'success',
            message: 'Payment confirmed and booking updated'
        });
    } catch (error) {
        console.error('Error in confirmPayment:', error);
        res.status(500).json({ error: 'Internal server error', details: error.message });
    }
};

module.exports = {
    createBooking,
    confirmPayment
};
