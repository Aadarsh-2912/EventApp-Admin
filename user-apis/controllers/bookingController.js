const { getFirestore, admin } = require('../config/firebase');
const { v4: uuidv4 } = require('uuid');
const Razorpay = require('razorpay');
const crypto = require('crypto');
const { sendNotification } = require('../../utils/socket');
const html_to_pdf = require('html-pdf-node');

const db = getFirestore();
const tastingCollection = db.collection('foodTastingOrders');

const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID;
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;

let razorpayInstance = null;
if (RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET) {
    razorpayInstance = new Razorpay({
        key_id: RAZORPAY_KEY_ID,
        key_secret: RAZORPAY_KEY_SECRET
    });
}


const createBooking = async (req, res) => {
    try {
        const {
            groupId,
            eventDate,
            eventType,
            eventTime,
            guestCount,
            religion,
            services,
            paymentDetails = {},
            isPaid: isPaidRaw,
            razorpayPaymentId,
            razorpayOrderId,
            razorpaySignature,
            ...rest
        } = req.body;

        if (!eventDate) {
            return res.status(400).json({ error: 'Missing required field: eventDate' });
        }

        let isPaid = isPaidRaw === true;

        // If Razorpay details are provided, verify signature before allowing booking
        if (razorpayPaymentId && razorpayOrderId && razorpaySignature) {
            if (!RAZORPAY_KEY_SECRET) {
                return res.status(500).json({
                    error: 'Razorpay secret not configured on server',
                });
            }

            const hmac = crypto.createHmac('sha256', RAZORPAY_KEY_SECRET);
            hmac.update(`${razorpayOrderId}|${razorpayPaymentId}`);
            const generatedSignature = hmac.digest('hex');

            if (generatedSignature !== razorpaySignature) {
                return res.status(400).json({
                    error: 'Invalid Razorpay signature. Payment could not be verified.',
                });
            }

            isPaid = true;
            paymentDetails.razorpayPaymentId = razorpayPaymentId;
            paymentDetails.razorpayOrderId = razorpayOrderId;
            paymentDetails.razorpaySignature = razorpaySignature;
            paymentDetails.status = paymentDetails.status || 'success';
        }

        // Only allow booking creation if payment is confirmed (either via Razorpay or explicit flag)
        if (isPaid !== true) {
            return res.status(402).json({
                error: 'Payment required',
                message: 'Booking cannot be created without a successful payment confirmation.'
            });
        }

        const bookingGroupId = groupId || `GRP-${uuidv4().slice(0, 8).toUpperCase()}`;
        const finalUserId = req.user.uid;

        // Refer & Earn Logic: Apply referral if valid code exists in request AND it is the first booking
        let appliedReferralInfo = null;
        const codeToVerify = req.body.referralCode;

        if (codeToVerify) {
            const bookingSnapshotCheck = await db.collection('bookings').where('userId', '==', finalUserId).limit(1).get();
            const isFirstBooking = bookingSnapshotCheck.empty;

            if (isFirstBooking) {
                const vendorRefSnapshot = await db.collection('vendors').where('referralCode', '==', codeToVerify.toUpperCase()).limit(1).get();
                if (!vendorRefSnapshot.empty) {
                    appliedReferralInfo = {
                        code: codeToVerify.toUpperCase(),
                        referrerUid: vendorRefSnapshot.docs[0].id,
                        type: 'vendor'
                    };
                }
            }
        }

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

            // Calculate 2% discount if referral applied
            const referralDiscountValue = appliedReferralInfo ? Math.round(serviceSubtotal * 0.02) : 0;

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
                religion: religion || null,

                pricing: {
                    subtotal: serviceSubtotal,
                    referralDiscount: referralDiscountValue,
                    gst: serviceGst,
                    totalAmount: (serviceSubtotal - referralDiscountValue) + serviceGst
                },
                referredBy: appliedReferralInfo ? {
                    ...appliedReferralInfo,
                    discountAmount: referralDiscountValue
                } : null,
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
        const { bookingId: paramBookingId } = req.params;
        const { groupId, bookingId: bodyBookingId, paymentDetails } = req.body;

        const targetBookingId = paramBookingId || bodyBookingId;

        if (!targetBookingId && !groupId) {
            return res.status(400).json({ error: 'Missing bookingId or groupId' });
        }

        const batch = db.batch();
        let updatedCount = 0;
        const rewardsToProcess = [];

        const processBooking = (doc) => {
            const data = doc.data();
            // If it's a new successful payment and has referral info
            if (data.referredBy && data.referredBy.referrerUid && data.paymentStatus !== 'success') {
                rewardsToProcess.push({
                    referrerUid: data.referredBy.referrerUid,
                    rewardAmount: data.referredBy.discountAmount || 0,
                    bookingId: doc.id,
                    referredUserId: data.userId
                });
            }

            batch.update(doc.ref, {
                paymentStatus: 'success',
                paymentDetails: paymentDetails || null,
                status: 'confirmed',
                updatedAt: new Date().toISOString()
            });
            updatedCount++;

            // Trigger real-time notification to vendor
            if (data.vendorId) {
                sendNotification(data.vendorId, 'BOOKING_CONFIRMED', {
                    title: 'New Booking',
                    message: `${data.category || 'Service'} Booking successful`,
                    imageUrl: data.userProfileImage || null,
                    bookingId: doc.id,
                    category: data.category
                });
            }

            // Trigger real-time notification to User (Customer)
            if (data.userId) {
                sendNotification(data.userId, 'BOOKING_CONFIRMED', {
                    title: 'Booking Successful',
                    message: `${data.category || 'Service'} Booking successful`,
                    imageUrl: data.vendorImage || data.vendorProfileImage || null,
                    bookingId: doc.id,
                    category: data.category
                });
            }
        };

        if (groupId) {
            const snapshot = await db.collection('bookings').where('bookingGroupId', '==', groupId).get();
            snapshot.forEach(processBooking);
        } else {
            const bookingRef = db.collection('bookings').doc(targetBookingId);
            const doc = await bookingRef.get();
            if (doc.exists) {
                processBooking(doc);
            }
        }

        if (updatedCount === 0) {
            return res.status(404).json({ error: 'No bookings found to confirm' });
        }

        await batch.commit();

        // Process referral rewards (separate batches for each referrer update)
        for (const reward of rewardsToProcess) {
            try {
                const vendorRef = db.collection('vendors').doc(reward.referrerUid);
                await vendorRef.update({
                    referralEarnings: admin.firestore.FieldValue.increment(reward.rewardAmount),
                    referralCount: admin.firestore.FieldValue.increment(1),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp()
                });

                // Record the reward
                await db.collection('referralRewards').add({
                    referrerUid: reward.referrerUid,
                    referredUserId: reward.referredUserId,
                    bookingId: reward.bookingId,
                    amount: reward.rewardAmount,
                    type: 'cashback',
                    status: 'completed',
                    createdAt: new Date().toISOString()
                });
            } catch (err) {
                console.error(`Failed to process reward for vendor ${reward.referrerUid}:`, err);
            }
        }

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

const cancelBooking = async (req, res) => {
    try {
        const userId = req.user && req.user.uid;
        const { groupId, bookingId } = req.body;

        if (!userId) {
            return res.status(401).json({ error: 'Unauthorized: User ID not found in token' });
        }

        if (!groupId && !bookingId) {
            return res.status(400).json({ error: 'Missing bookingId or groupId' });
        }

        const batch = db.batch();
        let deletedCount = 0;
        let ownershipError = false;

        if (groupId) {
            const snapshot = await db
                .collection('bookings')
                .where('bookingGroupId', '==', groupId)
                .get();

            if (snapshot.empty) {
                return res.status(404).json({ error: `No bookings found for Group: ${groupId}` });
            }

            snapshot.forEach(doc => {
                const data = doc.data();
                if (data.userId === userId) {
                    batch.delete(doc.ref);
                    deletedCount++;
                } else {
                    ownershipError = true;
                }
            });

            if (deletedCount === 0 && ownershipError) {
                return res.status(403).json({
                    error: 'Ownership Mismatch',
                    message: `Group ${groupId} exists but belongs to a different user account. You can only delete your own bookings.`
                });
            }
        } else if (bookingId) {
            const bookingRef = db.collection('bookings').doc(bookingId);
            const doc = await bookingRef.get();

            if (!doc.exists) {
                return res.status(404).json({ error: `Booking ID ${bookingId} not found.` });
            }

            const data = doc.data();
            if (data.userId !== userId) {
                return res.status(403).json({
                    error: 'Ownership Mismatch',
                    message: `Booking exists but belongs to a different user account (${data.userId}).`
                });
            }

            batch.delete(bookingRef);
            deletedCount = 1;
        }

        if (deletedCount === 0) {
            return res.status(404).json({ error: 'No bookings found to delete' });
        }

        await batch.commit();

        res.json({
            status: 'success',
            message: `Permanently deleted ${deletedCount} booking(s)`,
            groupId: groupId || null,
            bookingId: bookingId || null
        });
    } catch (error) {
        console.error('Error in cancelBooking:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

/**
 * GET /api/user/bookings/:bookingId/invoice/url
 * Returns a JSON response with the direct download URL for the invoice
 */
const getInvoiceUrl = async (req, res) => {
    try {
        const { bookingId } = req.params;
        const { uid } = req.user;

        // Verify ownership
        const doc = await db.collection('bookings').doc(bookingId).get();
        if (!doc.exists) return res.status(404).json({ error: 'Booking not found' });
        if (doc.data().userId !== uid) return res.status(403).json({ error: 'Unauthorized' });

        const baseUrl = `${req.protocol}://${req.get('host')}`;

        let token = req.query.token;
        if (!token && req.headers.authorization) {
            token = req.headers.authorization.split('Bearer ')[1].trim();
        }

        const downloadUrl = `${baseUrl}/api/user/bookings/${bookingId}/invoice?token=${token}&download=true`;

        res.json({
            status: 'success',
            invoiceUrl: downloadUrl
        });
    } catch (error) {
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
        const bookings = snapshot.docs.map(doc => {
            const data = doc.data();
            const baseUrl = `${req.protocol}://${req.get('host')}`;
            return {
                id: doc.id,
                ...data,
                invoiceUrl: `${baseUrl}/api/user/bookings/${doc.id}/invoice`
            };
        });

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

        const baseUrl = `${req.protocol}://${req.get('host')}`;
        let bookings = snapshot.docs.map(doc => {
            const data = doc.data();
            return {
                id: doc.id,
                ...data,
                invoiceUrl: `${baseUrl}/api/user/bookings/${doc.id}/invoice`
            };
        });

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

const getUserPaymentHistory = async (req, res) => {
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

        const payments = snapshot.docs.map(doc => {
            const data = doc.data();
            const total = data.pricing?.totalAmount || 0;
            const advance = Math.round(total * 0.20);
            const remaining = total - advance;
            const isAdvancePaid = data.paymentStatus === 'success';

            // Extract location from service-specific blob
            let location = 'Location not specified';
            const detailsKey = Object.keys(data).find(key => key.endsWith('Details'));
            if (detailsKey && data[detailsKey]) {
                const details = data[detailsKey];
                location = details.venueName || (details.logistics && details.logistics.venueName) || details.deliveryAddress || details.businessAddress?.address || location;
            }

            return {
                id: doc.id,
                title: data.category || 'Service',
                date: data.eventDate || 'N/A',
                location: location,
                totalAmount: total,
                totalStatus: (data.status === 'confirmed' && isAdvancePaid) ? 'Pending' : 'Pending',
                advance: advance,
                advanceStatus: isAdvancePaid ? 'Paid' : 'Pending',
                remaining: remaining,
                remainingStatus: 'Pending',
                createdAt: data.createdAt
            };
        });

        // Filter out those that aren't even initiated/pending if needed, but normally we show all
        const confirmedPayments = payments.filter(p => p.advanceStatus === 'Paid');

        confirmedPayments.sort((a, b) => {
            const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return bTime - aTime;
        });

        res.json({
            status: 'success',
            count: confirmedPayments.length,
            userId,
            data: confirmedPayments
        });
    } catch (error) {
        console.error('Error in getUserPaymentHistory:', error);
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
        // Refer & Earn Logic: Check for referral code in request if it is first booking
        let referralDiscount = 0;
        let appliedReferralInfo = null;

        const codeToVerify = req.body.referralCode;
        if (codeToVerify) {
            const userId = req.user.uid;
            const bookingSnapshot = await db.collection('bookings').where('userId', '==', userId).limit(1).get();
            const isFirstBooking = bookingSnapshot.empty;

            if (isFirstBooking) {
                const vendorRefSnapshot = await db.collection('vendors').where('referralCode', '==', codeToVerify.toUpperCase()).limit(1).get();
                if (!vendorRefSnapshot.empty) {
                    referralDiscount = Math.round(totalAmount * 0.02);
                    appliedReferralInfo = {
                        code: codeToVerify.toUpperCase(),
                        referrerUid: vendorRefSnapshot.docs[0].id,
                        discountAmount: referralDiscount,
                        type: 'vendor'
                    };
                    totalAmount = totalAmount - referralDiscount;
                }
            }
        }

        const amountToPayNow = Math.round(totalAmount * 0.20);
        const remainingAmount = totalAmount - amountToPayNow;

        if (!razorpayInstance || !RAZORPAY_KEY_ID) {
            return res.status(500).json({
                status: 'error',
                message: 'Razorpay is not configured on the server'
            });
        }

        const amountInPaise = amountToPayNow * 100;

        const order = await razorpayInstance.orders.create({
            amount: amountInPaise,
            currency: 'INR',
            receipt: `booking_${Date.now()}`
        });

        res.status(200).json({
            status: 'success',
            bookingSummary: summaryItems,
            totalAmount: totalAmount + referralDiscount, // Pre-discount total
            discountedTotal: totalAmount,
            referralApplied: !!appliedReferralInfo,
            referralDetails: appliedReferralInfo,
            pricingSummary: {
                subtotal: totalAmount + referralDiscount,
                referralDiscount,
                finalSubtotal: totalAmount,
                platformFee,
                amountToPayNow,
                remainingAmount
            },
            razorpay: {
                keyId: RAZORPAY_KEY_ID,
                orderId: order.id,
                amountInPaise: amountInPaise,
                currency: order.currency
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

const initiateTastingOrder = async (req, res) => {
    try {
        const {
            vendorId,
            packageId,
            deliveryDate,
            deliveryAddress,
            specialInstructions,
            pricing = {}
        } = req.body;

        if (!vendorId || !packageId || !deliveryDate) {
            return res.status(400).json({
                status: 'error',
                message: 'vendorId, packageId, and deliveryDate are required'
            });
        }

        const tastingPackageAmount = Number(pricing.tastingPackageAmount || 0);
        const deliveryFee = Number(pricing.deliveryFee || 0);

        if (tastingPackageAmount <= 0) {
            return res.status(400).json({
                status: 'error',
                message: 'pricing.tastingPackageAmount must be greater than 0'
            });
        }

        if (!razorpayInstance || !RAZORPAY_KEY_ID) {
            return res.status(500).json({
                status: 'error',
                message: 'Razorpay is not configured on the server'
            });
        }

        const totalAmount = tastingPackageAmount + deliveryFee;
        const amountInPaise = totalAmount * 100;

        const order = await razorpayInstance.orders.create({
            amount: amountInPaise,
            currency: 'INR',
            receipt: `tasting_${Date.now()}`
        });

        res.status(200).json({
            status: 'success',
            summary: {
                vendorId,
                packageId,
                deliveryDate,
                deliveryAddress: deliveryAddress || '',
                specialInstructions: specialInstructions || '',
                pricing: {
                    tastingPackageAmount,
                    deliveryFee,
                    totalAmount
                }
            },
            razorpay: {
                keyId: RAZORPAY_KEY_ID,
                orderId: order.id,
                amountInPaise,
                currency: order.currency
            }
        });
    } catch (error) {
        console.error('Error in initiateTastingOrder:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

const createTastingOrder = async (req, res) => {
    try {
        const userId = req.user && req.user.uid;
        if (!userId) {
            return res.status(401).json({ error: 'Unauthorized: User ID not found in token' });
        }

        const {
            vendorId,
            packageId,
            deliveryDate,
            deliveryAddress,
            specialInstructions,
            pricing = {},
            razorpayPaymentId,
            razorpayOrderId,
            razorpaySignature
        } = req.body;

        const isPaid = (req.body.isPaid === true || !!(razorpayPaymentId && razorpayOrderId && razorpaySignature));

        if (razorpayPaymentId && razorpayOrderId && razorpaySignature) {
            if (!RAZORPAY_KEY_SECRET) {
                return res.status(500).json({
                    status: 'error',
                    message: 'Razorpay secret not configured on server'
                });
            }

            const hmac = crypto.createHmac('sha256', RAZORPAY_KEY_SECRET);
            hmac.update(`${razorpayOrderId}|${razorpayPaymentId}`);
            const generatedSignature = hmac.digest('hex');

            if (generatedSignature !== razorpaySignature) {
                return res.status(400).json({
                    status: 'error',
                    message: 'Invalid Razorpay signature. Payment could not be verified.'
                });
            }
        }

        const tastingPackageAmount = Number(pricing.tastingPackageAmount || 0);
        const deliveryFee = Number(pricing.deliveryFee || 0);
        const totalAmount = tastingPackageAmount + deliveryFee;

        // Apply Referral Logic (from bookings pattern): First booking only
        let appliedReferralInfo = null;
        const codeToVerify = req.body.referralCode;
        if (codeToVerify) {
            const bookingSnapshotCheck = await db.collection('bookings').where('userId', '==', userId).limit(1).get();
            const isFirstBooking = bookingSnapshotCheck.empty;

            if (isFirstBooking) {
                const vendorRefSnapshot = await db.collection('vendors').where('referralCode', '==', codeToVerify.toUpperCase()).limit(1).get();
                if (!vendorRefSnapshot.empty) {
                    appliedReferralInfo = {
                        code: codeToVerify.toUpperCase(),
                        referrerUid: vendorRefSnapshot.docs[0].id,
                        type: 'vendor'
                    };
                }
            }
        }

        const referralDiscountValue = appliedReferralInfo ? Math.round(tastingPackageAmount * 0.02) : 0;

        const now = new Date().toISOString();
        const docRef = await tastingCollection.add({
            userId,
            vendorId,
            packageId,
            deliveryDate,
            deliveryAddress: deliveryAddress || '',
            specialInstructions: specialInstructions || '',
            pricing: {
                tastingPackageAmount,
                referralDiscount: referralDiscountValue,
                deliveryFee,
                totalAmount: (tastingPackageAmount - referralDiscountValue) + deliveryFee
            },
            referredBy: appliedReferralInfo ? {
                ...appliedReferralInfo,
                discountAmount: referralDiscountValue
            } : null,
            paymentStatus: isPaid ? 'success' : 'pending',
            paymentDetails: isPaid ? {
                razorpayPaymentId,
                razorpayOrderId,
                razorpaySignature,
                status: 'success'
            } : null,
            status: isPaid ? 'confirmed' : 'pending',
            createdAt: now,
            updatedAt: now
        });

        res.status(201).json({
            status: 'success',
            message: 'Food tasting order created successfully',
            data: {
                id: docRef.id,
                userId,
                vendorId,
                packageId,
                deliveryDate,
                deliveryAddress: deliveryAddress || '',
                specialInstructions: specialInstructions || '',
                pricing: {
                    tastingPackageAmount,
                    deliveryFee,
                    totalAmount
                },
                paymentStatus: 'success',
                status: 'confirmed',
                createdAt: now,
                updatedAt: now
            }
        });
    } catch (error) {
        console.error('Error in createTastingOrder:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

const confirmTastingPayment = async (req, res) => {
    try {
        const { orderId, paymentDetails } = req.body;

        if (!orderId) {
            return res.status(400).json({ status: 'error', message: 'Missing orderId' });
        }

        const orderRef = tastingCollection.doc(orderId);
        const orderDoc = await orderRef.get();

        if (!orderDoc.exists) {
            return res.status(404).json({ status: 'error', message: 'Tasting order not found' });
        }

        const data = orderDoc.data();
        if (data.paymentStatus === 'success') {
            return res.status(200).json({ status: 'success', message: 'Payment already confirmed' });
        }

        await orderRef.update({
            paymentStatus: 'success',
            paymentDetails: paymentDetails || null,
            status: 'confirmed',
            updatedAt: new Date().toISOString()
        });

        // Referral reward logic for tastings
        if (data.referredBy && data.referredBy.referrerUid) {
            try {
                const rewardAmount = data.referredBy.discountAmount || 0;
                const vendorRef = db.collection('vendors').doc(data.referredBy.referrerUid);
                await vendorRef.update({
                    referralEarnings: admin.firestore.FieldValue.increment(rewardAmount),
                    referralCount: admin.firestore.FieldValue.increment(1),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp()
                });

                await db.collection('referralRewards').add({
                    referrerUid: data.referredBy.referrerUid,
                    referredUserId: data.userId,
                    orderId: orderId,
                    amount: rewardAmount,
                    type: 'cashback_tasting',
                    status: 'completed',
                    createdAt: new Date().toISOString()
                });
            } catch (err) {
                console.error(`Failed to process reward for vendor ${data.referredBy.referrerUid}:`, err);
            }
        }

        res.json({
            status: 'success',
            message: 'Tasting order payment confirmed',
            orderId
        });

    } catch (error) {
        console.error('Error in confirmTastingPayment:', error);
        res.status(500).json({ status: 'error', message: 'Internal server error' });
    }
};

const getAllTastingMenus = async (req, res) => {
    try {
        const upcomingEventsCollection = db.collection('cateringUpcomingEvents');
        const vendorsCollection = db.collection('vendors');

        const eventsSnapshot = await upcomingEventsCollection.get();
        const events = eventsSnapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        if (events.length === 0) {
            return res.status(200).json({
                status: 'success',
                count: 0,
                data: []
            });
        }

        // Get unique vendor IDs to fetch details efficiently
        const vendorIds = [...new Set(events.map(event => event.vendorId))];

        // Fetch vendor details in parallel
        const vendorDocs = await Promise.all(
            vendorIds.map(vId => vendorsCollection.doc(vId).get())
        );

        const vendorMap = {};
        vendorDocs.forEach(doc => {
            if (doc.exists) {
                const data = doc.data();
                vendorMap[doc.id] = {
                    businessName: data.businessName,
                    profileImage: data.profile_img || (data.images && data.images[0]) || null,
                    location: data.businessAddress?.address || data.location || null,
                    rating: data.rating || 0
                };
            }
        });

        // Enrich events with vendor details
        const result = events.map(event => ({
            ...event,
            vendorDetails: vendorMap[event.vendorId] || { businessName: 'Unknown Vendor' }
        }));

        // Sort by createdAt (newest first)
        result.sort((a, b) => {
            const dateA = a.createdAt ? new Date(a.createdAt) : 0;
            const dateB = b.createdAt ? new Date(b.createdAt) : 0;
            return dateB - dateA;
        });

        res.status(200).json({
            status: 'success',
            count: result.length,
            data: result
        });

    } catch (error) {
        console.error('Error in getAllTastingMenus:', error);
        res.status(500).json({ status: 'error', message: 'Internal server error' });
    }
};

/**
 * GET /api/user/bookings/:bookingId/invoice
 * Generates a premium HTML invoice for the specified booking
 */
const downloadInvoice = async (req, res) => {
    try {
        const { bookingId } = req.params;
        const { uid } = req.user;

        const bookingRef = db.collection('bookings').doc(bookingId);
        const bookingDoc = await bookingRef.get();

        if (!bookingDoc.exists) {
            return res.status(404).json({ error: 'Booking not found' });
        }

        const booking = bookingDoc.data();

        // 🛡️ Security Check: Ensure user owns this booking
        if (booking.userId !== uid) {
            return res.status(403).json({ error: 'Unauthorized to access this invoice' });
        }

        // 🏗️ Fetch User and Vendor Details for Invoice
        const [userDoc, vendorDoc] = await Promise.all([
            db.collection('users').doc(booking.userId).get(),
            db.collection('vendors').doc(booking.vendorId).get()
        ]);

        const userData = userDoc.exists ? userDoc.data() : { name: 'Valued Customer', email: '', phoneNumber: '' };
        const vendorData = vendorDoc.exists ? vendorDoc.data() : { businessName: 'Our Partner Vendor', businessEmail: '', businessPhoneNumber: '' };

        // 🎨 Premium HTML Template
        const html = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Invoice - ${bookingId.slice(0, 8)}</title>
    <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 0; padding: 0; color: #333; background-color: #f9fafb; }
        .invoice-box { max-width: 800px; margin: 40px auto; padding: 40px; background: #fff; box-shadow: 0 10px 25px rgba(0,0,0,0.05); border-radius: 12px; }
        .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 40px; padding-bottom: 20px; border-bottom: 2px solid #f3f4f6; }
        .logo { font-size: 28px; font-weight: 800; color: #1e40af; letter-spacing: -1px; }
        .title { font-size: 32px; font-weight: 300; color: #6b7280; text-transform: uppercase; }
        .details-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-bottom: 40px; }
        .section-title { font-size: 14px; font-weight: 700; color: #9ca3af; text-transform: uppercase; margin-bottom: 12px; }
        .info-p { margin: 4px 0; font-size: 15px; line-height: 1.5; }
        .status-badge { display: inline-block; padding: 6px 12px; border-radius: 20px; font-size: 12px; font-weight: 600; text-transform: uppercase; background: #dcfce7; color: #166534; }
        .table { width: 100%; border-collapse: collapse; margin-bottom: 40px; }
        .table th { text-align: left; padding: 12px; border-bottom: 2px solid #f3f4f6; color: #6b7280; font-size: 13px; text-transform: uppercase; }
        .table td { padding: 16px 12px; border-bottom: 1px solid #f9fafb; font-size: 15px; }
        .totals-section { display: flex; justify-content: flex-end; }
        .totals-table { width: 300px; }
        .totals-row { display: flex; justify-content: space-between; padding: 8px 0; font-size: 15px; }
        .totals-row.grand-total { font-size: 20px; font-weight: 700; color: #1e40af; border-top: 2px solid #f3f4f6; margin-top: 12px; padding-top: 16px; }
        .footer { text-align: center; margin-top: 60px; color: #9ca3af; font-size: 13px; }
        @media print { .invoice-box { box-shadow: none; margin: 0; padding: 20px; } body { background: #fff; } }
    </style>
</head>
<body>
    <div class="invoice-box">
        <div class="header">
            <div class="logo">EventApp</div>
            <div class="title">Invoice</div>
        </div>

        <div class="details-grid">
            <div>
                <div class="section-title">Billed To</div>
                <p class="info-p"><strong>${userData.name}</strong></p>
                <p class="info-p">${userData.email || 'N/A'}</p>
                <p class="info-p">${userData.phoneNumber || ''}</p>
            </div>
            <div style="text-align: right;">
                <div class="section-title">Invoice Details</div>
                <p class="info-p">No: <strong>${bookingId.slice(0, 8).toUpperCase()}</strong></p>
                <p class="info-p">Date: ${new Date().toLocaleDateString()}</p>
                <p class="info-p">Booking Status: <span class="status-badge">${booking.status || 'Confirmed'}</span></p>
            </div>
        </div>

        <div class="details-grid">
            <div>
                <div class="section-title">Service Provider</div>
                <p class="info-p"><strong>${vendorData.businessName}</strong></p>
                <p class="info-p">${vendorData.businessEmail || ''}</p>
                <p class="info-p">${vendorData.businessPhoneNumber || ''}</p>
                <p class="info-p">${vendorData.businessAddress ? vendorData.businessAddress.address : ''}</p>
            </div>
            <div style="text-align: right;">
                <div class="section-title">Event Context</div>
                <p class="info-p">Service: <strong>${booking.category}</strong></p>
                <p class="info-p">Event Date: ${booking.eventDate}</p>
                <p class="info-p">Event Type: ${booking.eventType || 'N/A'}</p>
            </div>
        </div>

        <table class="table">
            <thead>
                <tr>
                    <th>Description</th>
                    <th style="text-align: center;">Qty</th>
                    <th style="text-align: right;">Price</th>
                    <th style="text-align: right;">Total</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>${booking.category} Services</strong><br><small style="color:#9ca3af">Service Booking Fee</small></td>
                    <td style="text-align: center;">1</td>
                    <td style="text-align: right;">₹${(booking.pricing?.subtotal || 0).toLocaleString()}</td>
                    <td style="text-align: right;">₹${(booking.pricing?.subtotal || 0).toLocaleString()}</td>
                </tr>
            </tbody>
        </table>

        <div class="totals-section">
            <div class="totals-table">
                <div class="totals-row">
                    <span>Subtotal</span>
                    <span>₹${(booking.pricing?.subtotal || 0).toLocaleString()}</span>
                </div>
                ${booking.pricing?.referralDiscount > 0 ? `
                <div class="totals-row" style="color: #166534">
                    <span>Referral Discount</span>
                    <span>- ₹${(booking.pricing.referralDiscount).toLocaleString()}</span>
                </div>
                ` : ''}
                <div class="totals-row">
                    <span>GST (18%)</span>
                    <span>₹${(booking.pricing?.gst || 0).toLocaleString()}</span>
                </div>
                <div class="totals-row grand-total">
                    <span>Total Paid</span>
                    <span>₹${(booking.pricing?.totalAmount || 0).toLocaleString()}</span>
                </div>
                <div class="totals-row" style="margin-top: 10px; font-size: 13px; color: #6b7280">
                    <span>Payment Status:</span>
                    <span style="color: #166534; font-weight: 600;">Successful</span>
                </div>
            </div>
        </div>

        <div class="footer">
            <p>Thank you for choosing EventApp. This is a computer-generated invoice and doesn't require a physical signature.</p>
            <p>&copy; 2026 EventApp. All rights reserved.</p>
        </div>
    </div>
</body>
</html>
        `;

        // Generate PDF from HTML
        const options = { format: 'A4', printBackground: true };
        const file = { content: html };

        html_to_pdf.generatePdf(file, options).then(pdfBuffer => {
            res.setHeader('Content-Type', 'application/pdf');
            const filename = `invoice_${bookingId.slice(0, 8)}.pdf`;

            if (req.query.download === 'true') {
                res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
            } else {
                res.setHeader('Content-Disposition', `inline; filename=${filename}`);
            }

            res.send(pdfBuffer);
        }).catch(err => {
            console.error('PDF Generation Error:', err);
            res.status(500).json({ error: 'Failed to generate PDF' });
        });

    } catch (error) {
        console.error('Error generating invoice:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

module.exports = {
    createBooking,
    initiateBooking,
    confirmPayment,
    getBookingsByGroup,
    getUserBookingHistory,
    getUserPaymentHistory,
    cancelBooking,
    initiateTastingOrder,
    createTastingOrder,
    confirmTastingPayment,
    getAllTastingMenus,
    downloadInvoice,
    getInvoiceUrl
};
