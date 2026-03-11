const { getFirestore } = require('../config/firebase');
const { v4: uuidv4 } = require('uuid');


const createBooking = async (req, res) => {
    try {
        const db = getFirestore();
        const {
            groupId,
            eventDate,
            eventType,
            eventTime,    // New field from UI
            guestCount,   // New field from UI
            budget,       // New field from UI
            religion,     // New field from UI
            services,     // New field: Array of service types
            paymentDetails,
            isPaid,
            ...rest
        } = req.body;

        if (!eventDate) {
            return res.status(400).json({ error: 'Missing required field: eventDate' });
        }

        // Only allow booking creation if payment is confirmed
        if (isPaid !== true) {
            return res.status(402).json({
                error: 'Payment required',
                message: 'Booking cannot be created without a successful payment confirmation.'
            });
        }

        const bookingGroupId = groupId || `GRP-${uuidv4().slice(0, 8).toUpperCase()}`;
        const finalUserId = req.user.uid;
        const createdBookings = [];
        const batch = db.batch();

        // 1. Identify all service blobs (keys ending in 'Details')
        const serviceKeys = Object.keys(rest).filter(key => key.endsWith('Details'));

        if (serviceKeys.length === 0) {
            return res.status(400).json({ error: 'No service details provided (e.g., floristDetails, venueDetails)' });
        }

        for (const key of serviceKeys) {
            const details = rest[key];
            if (!details || !details.vendorId) continue;

            // Extract Category from key (e.g., "floristDetails" -> "Florist")
            const category = key.replace('Details', '').charAt(0).toUpperCase() + key.replace('Details', '').slice(1);

            const bookingId = uuidv4();
            const bookingRef = db.collection('bookings').doc(bookingId);

            const serviceSubtotal = Number(details.totalAmount || 0);
            const serviceGst = Math.round(serviceSubtotal * 0.18);

            const bookingData = {
                id: bookingId,
                bookingGroupId,
                userId: finalUserId,
                vendorId: details.vendorId,
                category,
                // The service-specific blob exactly as requested
                [key]: details,

                // Shared Meta Data
                eventDate,
                eventType: eventType || null,
                eventTime: eventTime || null,
                guestCount: guestCount || null,
                budget: budget || null,
                religion: religion || null,

                pricing: {
                    subtotal: serviceSubtotal,
                    gst: serviceGst,
                    totalAmount: serviceSubtotal + serviceGst
                },
                paymentStatus: paymentDetails ? (paymentDetails.status || 'pending') : 'pending',
                status: (paymentDetails && paymentDetails.status === 'success') ? 'confirmed' : 'pending',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            };

            batch.set(bookingRef, bookingData);
            createdBookings.push(bookingData);
        }

        if (createdBookings.length === 0) {
            return res.status(400).json({ error: 'No valid vendor details found in any blob' });
        }

        await batch.commit();

        // Calculate Group Summary
        const groupSnapshot = await db.collection('bookings').where('bookingGroupId', '==', bookingGroupId).get();
        let groupSubtotal = 0;
        let groupGst = 0;
        groupSnapshot.forEach(doc => {
            const data = doc.data();
            groupSubtotal += (data.pricing?.subtotal || 0);
            groupGst += (data.pricing?.gst || 0);
        });

        res.status(201).json({
            message: 'Bookings created/updated successfully',
            groupId: bookingGroupId,
            newBookingIds: createdBookings.map(b => b.id),
            groupSummary: {
                subtotal: groupSubtotal,
                gst: groupGst,
                platformFee: 100,
                totalAmount: groupSubtotal + groupGst + 100
            },
            data: createdBookings
        });

    } catch (error) {
        console.error('Error in createBooking:', error);
        res.status(500).json({ error: 'Internal server error', details: error.message });
    }
};


const confirmPayment = async (req, res) => {
    try {
        const db = getFirestore();
        const { bookingId: paramBookingId } = req.params;
        const { groupId, bookingId: bodyBookingId, paymentDetails } = req.body;

        const targetBookingId = paramBookingId || bodyBookingId;

        if (!targetBookingId && !groupId) {
            return res.status(400).json({ error: 'Missing bookingId or groupId' });
        }

        const batch = db.batch();
        let updatedCount = 0;

        if (groupId) {
            const snapshot = await db.collection('bookings').where('bookingGroupId', '==', groupId).get();
            snapshot.forEach(doc => {
                batch.update(doc.ref, {
                    paymentStatus: 'success',
                    paymentDetails: paymentDetails || null,
                    status: 'confirmed',
                    updatedAt: new Date().toISOString()
                });
                updatedCount++;
            });
        } else {
            const bookingRef = db.collection('bookings').doc(targetBookingId);
            const doc = await bookingRef.get();
            if (doc.exists) {
                batch.update(bookingRef, {
                    paymentStatus: 'success',
                    paymentDetails: paymentDetails || null,
                    status: 'confirmed',
                    updatedAt: new Date().toISOString()
                });
                updatedCount = 1;
            }
        }

        if (updatedCount === 0) {
            return res.status(404).json({ error: 'No bookings found to confirm' });
        }

        await batch.commit();

        res.json({
            status: 'success',
            message: `Confirmed ${updatedCount} booking(s)`,
            groupId: groupId || null,
            bookingId: targetBookingId || null
        });
    } catch (error) {
        console.error('Error in confirmPayment:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

const getBookingsByGroup = async (req, res) => {
    try {
        const db = getFirestore();
        const { groupId } = req.params;

        if (!groupId) {
            return res.status(400).json({ error: 'Missing groupId' });
        }

        const snapshot = await db.collection('bookings').where('bookingGroupId', '==', groupId).get();
        const bookings = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        res.json({
            status: 'success',
            count: bookings.length,
            groupId: groupId,
            data: bookings
        });
    } catch (error) {
        console.error('Error in getBookingsByGroup:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

const getUserBookingHistory = async (req, res) => {
    try {
        const db = getFirestore();
        const userId = req.user && req.user.uid;

        if (!userId) {
            return res.status(401).json({ error: 'Unauthorized: User ID not found in token' });
        }

        const snapshot = await db
            .collection('bookings')
            .where('userId', '==', userId)
            .get();

        let bookings = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data(),
        }));

        // Sort in-memory by createdAt (newest first) to avoid Firestore composite index issues
        bookings.sort((a, b) => {
            const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return bTime - aTime;
        });

        res.json({
            status: 'success',
            count: bookings.length,
            userId,
            data: bookings,
        });
    } catch (error) {
        console.error('Error in getUserBookingHistory:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

const initiateBooking = async (req, res) => {
    try {
        const {
            eventDate,
            eventType,
            eventTime,
            guestCount,
            budget,
            religion,
            services,
            isPaid,
            ...rest
        } = req.body;

        const serviceKeys = Object.keys(rest).filter(key => key.endsWith('Details'));

        if (serviceKeys.length === 0) {
            return res.status(400).json({ error: 'No service details provided' });
        }

        const summaryItems = [];
        let totalAmount = 0;

        for (const key of serviceKeys) {
            const details = rest[key];
            if (!details) continue;

            const category = key.replace('Details', '').charAt(0).toUpperCase() + key.replace('Details', '').slice(1);
            const businessName = details.businessName || 'Unnamed Vendor';
            const price = Number(details.totalAmount || 0);

            summaryItems.push({
                category,
                businessName,
                price,
                image: details.image || null
            });
            totalAmount += price;
        }

        const platformFee = 100;
        const amountToPayNow = Math.round(totalAmount * 0.20);
        const remainingAmount = totalAmount - amountToPayNow;

        res.status(200).json({
            status: 'success',
            bookingSummary: summaryItems,
            totalAmount, // Direct total amount for easy access
            pricingSummary: {
                subtotal: totalAmount,
                platformFee,
                amountToPayNow,
                remainingAmount
            },
            paymentMethods: [
                { id: 'upi', name: 'UPI', convenienceFee: 10 },
                { id: 'net_banking', name: 'Net Banking', convenienceFee: 15 },
                { id: 'card', name: 'Credit/Debit Card', convenienceFee: 20 }
            ],
            disclaimer: "Remaining 80% amount to be paid directly to vendor."
        });

    } catch (error) {
        console.error('Error in initiateBooking:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

module.exports = {
    createBooking,
    initiateBooking,
    confirmPayment,
    getBookingsByGroup,
    getUserBookingHistory,
};
