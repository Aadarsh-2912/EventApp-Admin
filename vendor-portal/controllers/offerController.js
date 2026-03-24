const { getFirestore, admin } = require('../config/firebase');
const { sendNotification, broadcastNotification } = require('../../utils/socket');

const db = getFirestore();
const offersCollection = db.collection('offers');
const vendorsCollection = db.collection('vendors');

const parseOfferExpiryDate = (endDateRaw) => {
    if (!endDateRaw || typeof endDateRaw !== 'string') return null;
    const endDate = endDateRaw.trim();
    if (!endDate) return null;

    // Accept DD/MM/YYYY (treat as end-of-day UTC)
    const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(endDate);
    if (dmy) {
        const [, dd, mm, yyyy] = dmy;
        const date = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd), 23, 59, 59, 999));
        return Number.isNaN(date.getTime()) ? null : date;
    }

    // Accept YYYY-MM-DD (treat as end-of-day UTC)
    const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endDate);
    if (ymd) {
        const [, yyyy, mm, dd] = ymd;
        const date = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd), 23, 59, 59, 999));
        return Number.isNaN(date.getTime()) ? null : date;
    }

    // Fallback: ISO8601 or any JS-parseable datetime string
    const date = new Date(endDate);
    return Number.isNaN(date.getTime()) ? null : date;
};

// Helper to map service category names to collection names
const getServiceCollectionName = (serviceCategory) => {
    // Map based on known categories from vendor registration
    const map = {
        'Photography': 'photography',
        'Videography': 'photography', // Usually combined
        'Catering': 'catering',
        'Venue': 'venues', // Check exact collection name: Venue.js uses 'venues'
        'Decoration': 'decoration',
        'Florist': 'florist',
        'Makeup': 'makeup',
        'Car Rental': 'carRental', // Check CarRental.js: uses 'carRental'
        'Religious Officiant': 'religiousOfficiant', // Guessing based on route file name
        'Delivery Partner': 'deliveryPartner',
        'Music & Entertainment': 'musicEntertainment',
        'Bawarchi': 'bawarchi',
        'Invitation Card': 'invitationCard'
    };
    return map[serviceCategory] || null;
};

const createOffer = async (req, res) => {
    try {
        const { uid } = req.user;
        const { startDate, endDate, discountPercentage, description } = req.body;

        // 1. Basic Validation
        if (!startDate || !endDate || !discountPercentage || !description) {
            return res.status(400).json({
                status: 'error',
                message: 'All fields are required: startDate, endDate, discountPercentage, description'
            });
        }

        // 2. Fetch Vendor Details
        const vendorDoc = await vendorsCollection.doc(uid).get();
        if (!vendorDoc.exists) {
            return res.status(404).json({
                status: 'error',
                message: 'Vendor profile not found'
            });
        }
        const vendorData = vendorDoc.data();
        const serviceCategory = vendorData.service; // e.g., "Photography"

        // 3. Fetch Service Details
        let serviceDetails = {};
        const collectionName = getServiceCollectionName(serviceCategory);

        if (collectionName) {
            const serviceSnapshot = await db.collection(collectionName)
                .where('vendorId', '==', uid)
                .limit(1)
                .get();

            if (!serviceSnapshot.empty) {
                const serviceDoc = serviceSnapshot.docs[0];
                serviceDetails = {
                    id: serviceDoc.id,
                    ...serviceDoc.data()
                };
            }
        } else {
            // Fallback: Try to find any service document if category mapping fails or is generic
            // For now, we'll proceed with empty service details but log a warning
            console.warn(`Could not map service category '${serviceCategory}' to a collection for vendor ${uid}`);
        }

        const expiryDate = parseOfferExpiryDate(endDate);
        if (!expiryDate) {
            return res.status(400).json({
                status: 'error',
                message: 'Invalid endDate. Use ISO datetime, YYYY-MM-DD, or DD/MM/YYYY.'
            });
        }

        // 4. Create Offer Object
        const offerData = {
            vendorId: uid,
            vendorName: vendorData.name || '',
            businessName: vendorData.businessName || '',
            vendorImage: vendorData.profileImage || '',
            serviceCategory: serviceCategory || 'Unknown',
            serviceDetails: serviceDetails, // Embedding the JSON as requested

            startDate: startDate, // stored as string (ISO or DD/MM/YYYY as passed)
            endDate: endDate,
            discountPercentage: Number(discountPercentage),
            description: description,

            // For Firestore TTL: enable TTL on this field in Firebase console to auto-delete after expiry.
            expiresAt: admin.firestore.Timestamp.fromDate(expiryDate),

            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            status: 'active' // Optional status field
        };

        // 5. Save to Firestore
        const docRef = await offersCollection.add(offerData);

        // Notify vendor
        sendNotification(uid, 'OFFER_CREATED', {
            title: 'Offer Created',
            message: `Your ${offerData.discountPercentage}% discount offer is active`,
            imageUrl: offerData.vendorImage || null,
            offerId: docRef.id,
            discount: offerData.discountPercentage
        });

        // Broadcast to all users
        broadcastNotification('NEW_OFFER_AVAILABLE', {
            title: 'New Offer',
            message: `Get ${offerData.discountPercentage}% off on ${offerData.serviceCategory}`,
            imageUrl: offerData.vendorImage || null,
            vendorId: uid,
            discount: offerData.discountPercentage,
            category: offerData.serviceCategory
        });

        res.status(201).json({
            status: 'success',
            message: 'Offer created successfully',
            data: {
                offerId: docRef.id,
                ...offerData
            }
        });

    } catch (error) {
        console.error('Error creating offer:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to create offer',
            error: error.message
        });
    }
};

const getVendorOffers = async (req, res) => {
    try {
        const { uid } = req.user;
        const snapshot = await offersCollection.where('vendorId', '==', uid).get();

        const offers = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        // Sort in-memory to avoid requiring a composite index
        offers.sort((a, b) => {
            const dateA = a.createdAt ? new Date(a.createdAt) : 0;
            const dateB = b.createdAt ? new Date(b.createdAt) : 0;
            return dateB - dateA;
        });

        res.json({
            status: 'success',
            count: offers.length,
            data: offers
        });
    } catch (error) {
        res.status(500).json({ status: 'error', message: error.message });
    }
};

const getAllOffers = async (req, res) => {
    try {
        const { status } = req.query;

        let query = offersCollection;
        if (status && typeof status === 'string' && status.trim()) {
            query = query.where('status', '==', status.trim());
        }

        const snapshot = await query.get();

        const offers = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        // Sort in-memory to avoid requiring an index
        offers.sort((a, b) => {
            const dateA = a.createdAt ? new Date(a.createdAt) : 0;
            const dateB = b.createdAt ? new Date(b.createdAt) : 0;
            return dateB - dateA;
        });

        res.json({
            status: 'success',
            count: offers.length,
            data: offers
        });
    } catch (error) {
        res.status(500).json({ status: 'error', message: error.message });
    }
};

module.exports = {
    createOffer,
    getVendorOffers,
    getAllOffers
};
