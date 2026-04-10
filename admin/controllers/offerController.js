const { getFirestore, admin } = require('../../config/firebase');
const { sendNotification, broadcastNotification } = require('../../utils/socket');

const db = getFirestore();
const offersCollection = db.collection('offers');
const vendorsCollection = db.collection('vendors');

/**
 * Parses a date string into a Date object (end of day).
 * Support DD/MM/YYYY and YYYY-MM-DD formats.
 */
const parseOfferExpiryDate = (endDateRaw) => {
    if (!endDateRaw || typeof endDateRaw !== 'string') return null;
    const endDate = endDateRaw.trim();
    if (!endDate) return null;

    // DD/MM/YYYY
    const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(endDate);
    if (dmy) {
        const [, dd, mm, yyyy] = dmy;
        const date = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd), 23, 59, 59, 999));
        return Number.isNaN(date.getTime()) ? null : date;
    }

    // YYYY-MM-DD
    const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endDate);
    if (ymd) {
        const [, yyyy, mm, dd] = ymd;
        const date = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd), 23, 59, 59, 999));
        return Number.isNaN(date.getTime()) ? null : date;
    }

    const date = new Date(endDate);
    return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * Maps service category name to collection name.
 */
const getServiceCollectionName = (serviceCategory) => {
    const map = {
        'Photography': 'photography',
        'Videography': 'photography',
        'Catering': 'catering',
        'Venue': 'venues',
        'Decoration': 'decoration',
        'Florist': 'florist',
        'Makeup': 'makeup',
        'Car Rental': 'carRental',
        'Religious Officiant': 'religiousOfficiant',
        'Delivery Partner': 'deliveryPartner',
        'Music & Entertainment': 'musicEntertainment',
        'Bawarchi': 'bawarchi',
        'Invitation Card': 'invitationCard'
    };
    return map[serviceCategory] || null;
};

/**
 * POST /api/admin/offers
 * Create an offer for a specific vendor.
 */
const createOffer = async (req, res) => {
    try {
        const {
            vendorId,
            startDate,
            endDate,
            discountPercentage,
            description
        } = req.body;

        // 1. Validation
        if (!vendorId || !startDate || !endDate || !discountPercentage || !description) {
            return res.status(400).json({
                status: 'error',
                message: 'vendorId, startDate, endDate, discountPercentage, and description are required'
            });
        }

        // 2. Fetch Vendor
        const vendorDoc = await vendorsCollection.doc(vendorId).get();
        if (!vendorDoc.exists) {
            return res.status(404).json({
                status: 'error',
                message: 'Vendor not found'
            });
        }
        const vendorData = vendorDoc.data();
        const serviceCategory = vendorData.service;

        // 3. Fetch Service Details
        let serviceDetails = {};
        const collectionName = getServiceCollectionName(serviceCategory);
        if (collectionName) {
            const serviceSnapshot = await db.collection(collectionName)
                .where('vendorId', '==', vendorId)
                .limit(1)
                .get();
            if (!serviceSnapshot.empty) {
                const serviceDoc = serviceSnapshot.docs[0];
                serviceDetails = { id: serviceDoc.id, ...serviceDoc.data() };
            }
        }

        const expiryDate = parseOfferExpiryDate(endDate);
        if (!expiryDate) {
            return res.status(400).json({
                status: 'error',
                message: 'Invalid endDate. Use YYYY-MM-DD or DD/MM/YYYY.'
            });
        }

        // 4. Create Offer Object
        const offerData = {
            vendorId: vendorId,
            vendorName: vendorData.name || '',
            businessName: vendorData.businessName || '',
            vendorImage: vendorData.profileImage || '',
            serviceCategory: serviceCategory || 'Unknown',
            serviceDetails: serviceDetails,
            startDate: startDate,
            endDate: endDate,
            discountPercentage: Number(discountPercentage),
            description: description,
            expiresAt: admin.firestore.Timestamp.fromDate(expiryDate),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            status: 'active',
            createdBy: 'admin' // Track that this was created by admin
        };

        // 5. Save
        const docRef = await offersCollection.add(offerData);

        // Notify vendor
        sendNotification(vendorId, 'OFFER_CREATED', {
            title: 'Offer Created by Admin',
            message: `An admin has created a ${offerData.discountPercentage}% discount offer for you`,
            offerId: docRef.id,
            discount: offerData.discountPercentage
        });

        // Broadcast to users
        broadcastNotification('NEW_OFFER_AVAILABLE', {
            title: 'New Offer',
            message: `Get ${offerData.discountPercentage}% off on ${offerData.serviceCategory}`,
            vendorId: vendorId,
            discount: offerData.discountPercentage,
            category: offerData.serviceCategory
        });

        res.status(201).json({
            status: 'success',
            message: 'Offer created successfully by admin',
            data: { offerId: docRef.id, ...offerData }
        });

    } catch (error) {
        console.error('Admin createOffer error:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to create offer',
            error: error.message
        });
    }
};

/**
 * GET /api/admin/offers/active
 * Get all currently active offers across all vendors.
 */
const getActiveOffers = async (req, res) => {
    try {
        const snapshot = await offersCollection
            .where('status', '==', 'active')
            .get();

        const offers = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        // Filter out expired ones in case TTL hasn't kicked in
        const now = new Date();
        const activeOffers = offers.filter(o => {
            if (o.expiresAt && o.expiresAt.toDate) {
                return o.expiresAt.toDate() > now;
            }
            return true;
        });

        // Sort by newest
        activeOffers.sort((a, b) => {
            const da = a.createdAt ? new Date(a.createdAt) : 0;
            const db = b.createdAt ? new Date(b.createdAt) : 0;
            return db - da;
        });

        res.json({
            status: 'success',
            count: activeOffers.length,
            data: activeOffers
        });
    } catch (error) {
        console.error('Admin getActiveOffers error:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

/**
 * DELETE /api/admin/offers/:offerId
 */
const deleteOffer = async (req, res) => {
    try {
        const { offerId } = req.params;
        if (!offerId) {
            return res.status(400).json({ status: 'error', message: 'Offer ID is required' });
        }

        const docRef = offersCollection.doc(offerId);
        const doc = await docRef.get();
        if (!doc.exists) {
            return res.status(404).json({ status: 'error', message: 'Offer not found' });
        }

        await docRef.delete();

        res.json({
            status: 'success',
            message: 'Offer deleted successfully'
        });
    } catch (error) {
        console.error('Admin deleteOffer error:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

module.exports = {
    createOffer,
    getActiveOffers,
    deleteOffer
};
