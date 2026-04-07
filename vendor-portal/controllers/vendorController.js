const { getFirestore, getAdmin } = require('../config/firebase');
const Razorpay = require('razorpay');
const crypto = require('crypto');
const { sendNotification } = require('../../utils/socket');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const vendorsCollection = db.collection('vendors');
const vendorPackagesCollection = db.collection('vendorPackages');

const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID;
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;

let razorpayInstance = null;
if (RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET) {
    razorpayInstance = new Razorpay({
        key_id: RAZORPAY_KEY_ID,
        key_secret: RAZORPAY_KEY_SECRET
    });
}

const normalizeAdvertiseForVendor = async (uid, vendorData) => {
    if (!vendorData) return vendorData;

    const advertiseUntil = vendorData.advertiseUntil;
    const untilMs = advertiseUntil && typeof advertiseUntil.toDate === 'function'
        ? advertiseUntil.toDate().getTime()
        : (advertiseUntil ? new Date(advertiseUntil).getTime() : null);

    if (vendorData.Advertise === true && untilMs && Number.isFinite(untilMs) && Date.now() > untilMs) {
        await vendorsCollection.doc(uid).update({
            Advertise: false,
            advertiseUntil: null,
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });
        return { ...vendorData, Advertise: false, advertiseUntil: null };
    }

    return vendorData;
};

const PREDEFINED_BANKS = [
    { id: 'sbi', name: 'State bank' },
    { id: 'hdfc', name: 'HDFC' },
    { id: 'pnb', name: 'PNB' },
    { id: 'idbi', name: 'IDBI' },
    { id: 'union', name: 'Union Bank' },
    { id: 'axis', name: 'Axis Bank' },
    { id: 'yes', name: 'Yes Bank' },
    { id: 'icici', name: 'ICICI' },
    { id: 'bob', name: 'Bank of Baroda' }
];

const generateReferralCode = (name) => {
    const prefix = name ? name.substring(0, 5).toUpperCase().replace(/\s/g, '') : 'EVENT';
    const random = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `${prefix}${random}`;
};

const getVendorProfile = async (req, res) => {
    try {
        const { uid } = req.user;

        let doc = await vendorsCollection.doc(uid).get();

        if (!doc.exists) {
            return res.status(404).json({
                status: 'error',
                message: 'Vendor profile not found'
            });
        }

        let vendorData = doc.data();

        // Auto-generate referral code if missing
        if (!vendorData.referralCode) {
            const newCode = generateReferralCode(vendorData.businessName || vendorData.name);
            await vendorsCollection.doc(uid).update({
                referralCode: newCode,
                referralEarnings: 0,
                referralCount: 0,
                updatedAt: admin.firestore.FieldValue.serverTimestamp()
            });
            vendorData.referralCode = newCode;
            vendorData.referralEarnings = 0;
            vendorData.referralCount = 0;
        }

        vendorData = await normalizeAdvertiseForVendor(uid, vendorData);

        res.json({
            status: 'success',
            data: {
                vendorId: doc.id,
                ...vendorData,
                referralCode: vendorData.referralCode,
                referralStats: {
                    earnings: vendorData.referralEarnings || 0,
                    totalReferrals: vendorData.referralCount || 0
                },
                // Format timestamps
                dateOfBirth: vendorData.dateOfBirth?.toDate ? vendorData.dateOfBirth.toDate().toISOString() : vendorData.dateOfBirth,
                createdAt: vendorData.createdAt?.toDate ? vendorData.createdAt.toDate().toISOString() : vendorData.createdAt,
                updatedAt: vendorData.updatedAt?.toDate ? vendorData.updatedAt.toDate().toISOString() : vendorData.updatedAt,
                profile_img: vendorData.profile_img || null
            }
        });

    } catch (error) {
        console.error('Error fetching vendor profile:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch vendor profile',
            error: error.message
        });
    }
};

const initiateAdvertise = async (req, res) => {
    try {
        const { description } = req.body;

        if (!description) {
            return res.status(400).json({ status: 'error', message: 'Description is required' });
        }

        if (!razorpayInstance || !RAZORPAY_KEY_ID) {
            return res.status(500).json({ status: 'error', message: 'Razorpay is not configured' });
        }

        const amount = 299 * 100; // Fixed fee: ₹299 (in paise)
        const currency = 'INR';

        const order = await razorpayInstance.orders.create({
            amount,
            currency,
            receipt: `advertise_${Date.now()}`
        });

        res.json({
            status: 'success',
            message: 'Advertisement order created. Please proceed with payment.',
            razorpay: {
                keyId: RAZORPAY_KEY_ID,
                orderId: order.id,
                amountInPaise: order.amount,
                currency: order.currency,
                description: description
            }
        });

    } catch (error) {
        console.error('Error initiating advertise:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to initiate advertise',
            error: error.message
        });
    }
};

const confirmAdvertise = async (req, res) => {
    try {
        const { uid } = req.user;
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature, description } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({ status: 'error', message: 'Missing payment signature details' });
        }

        // 1. Verify Razorpay Signature
        const hmac = crypto.createHmac('sha256', RAZORPAY_KEY_SECRET);
        hmac.update(razorpay_order_id + '|' + razorpay_payment_id);
        const generatedSignature = hmac.digest('hex');

        if (generatedSignature !== razorpay_signature) {
            return res.status(400).json({ status: 'error', message: 'Invalid payment signature' });
        }

        // 2. Activate Promotion for 24 hours
        const now = Date.now();
        const advertiseUntil = new Date(now + 24 * 60 * 60 * 1000);

        await vendorsCollection.doc(uid).set({
            Advertise: true,
            advertiseUntil: admin.firestore.Timestamp.fromDate(advertiseUntil),
            advertiseDescription: description || '',
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        // Notify vendor
        sendNotification(uid, 'ADVERTISE_ACTIVATED', {
            title: 'Promotion Active',
            message: 'Your profile is now featured for 24 hours',
            description: description,
            advertiseUntil: advertiseUntil.toISOString(),
            imageUrl: null // System icon will be used by frontend
        });

        res.json({
            status: 'success',
            message: 'Advertise enabled successfully for 24 hours',
            data: {
                Advertise: true,
                advertiseUntil: advertiseUntil.toISOString(),
                advertiseDescription: description
            }
        });

    } catch (error) {
        console.error('Error confirming advertisement payment:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to confirm advertisement',
            error: error.message
        });
    }
};


const updateVendorProfile = async (req, res) => {
    try {
        const { uid } = req.user;
        const updates = req.body;

        // Prevent updating critical fields that shouldn't be changed directly or require special handling
        const forbiddenUpdates = ['vendorId', 'authUid', 'createdAt', 'role', 'service', 'phoneNumber', 'whatsappNumber', 'service_status', 'adminVerified', 'profile_img', 'bank_details']; // Service usually changed via admin or specific flow

        const cleanUpdates = Object.keys(updates)
            .filter(key => !forbiddenUpdates.includes(key) && updates[key] !== undefined)
            .reduce((obj, key) => {
                obj[key] = updates[key];
                return obj;
            }, {});

        if (Object.keys(cleanUpdates).length === 0) {
            return res.status(400).json({
                status: 'error',
                message: 'No valid fields to update'
            });
        }

        // Add updated timestamp
        cleanUpdates.updatedAt = new Date(); // Or admin.firestore.FieldValue.serverTimestamp() if imported

        const docRef = vendorsCollection.doc(uid);

        // Update in Firestore
        await docRef.update(cleanUpdates);

        // Fetch updated doc
        const updatedDoc = await docRef.get();
        const vendorData = updatedDoc.data();

        res.json({
            status: 'success',
            message: 'Profile updated successfully',
            data: {
                vendorId: updatedDoc.id,
                ...vendorData,
                dateOfBirth: vendorData.dateOfBirth?.toDate ? vendorData.dateOfBirth.toDate().toISOString() : vendorData.dateOfBirth,
                createdAt: vendorData.createdAt?.toDate ? vendorData.createdAt.toDate().toISOString() : vendorData.createdAt,
                updatedAt: vendorData.updatedAt?.toDate ? vendorData.updatedAt.toDate().toISOString() : (vendorData.updatedAt?.toISOString ? vendorData.updatedAt.toISOString() : vendorData.updatedAt),
                profile_img: vendorData.profile_img || null
            }
        });

    } catch (error) {
        console.error('Error updating vendor profile:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to update profile',
            error: error.message
        });
    }
};


const updateProfileImage = async (req, res) => {
    try {
        const { uid } = req.user;
        const file = req.file;

        if (!file) {
            return res.status(400).json({
                status: 'error',
                message: 'No image file provided'
            });
        }

        const folder = 'vendor_profiles';
        const filename = `${uid}_${Date.now()}_${file.originalname}`;
        const remoteFile = bucket.file(`${folder}/${filename}`);

        await remoteFile.save(file.buffer, {
            metadata: { contentType: file.mimetype },
        });

        await remoteFile.makePublic();
        const publicUrl = remoteFile.publicUrl();

        await vendorsCollection.doc(uid).update({
            profile_img: publicUrl,
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });

        res.json({
            status: 'success',
            message: 'Profile image updated successfully',
            data: {
                profile_img: publicUrl
            }
        });

    } catch (error) {
        console.error('Error updating vendor profile image:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to update profile image',
            error: error.message
        });
    }
};


const logoutVendor = async (req, res) => {
    try {
        const { uid } = req.user;

        // Optionally update lastLogoutAt
        await vendorsCollection.doc(uid).update({
            lastLogoutAt: new Date(),
            isOnline: false // If you are tracking online status
        });

        res.json({
            status: 'success',
            message: 'Logged out successfully'
        });
    } catch (error) {
        console.error('Error logging out vendor:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to logout',
            error: error.message
        });
    }
};


const getPredefinedBanks = async (req, res) => {
    res.json({
        status: 'success',
        data: PREDEFINED_BANKS
    });
};


const updateBankDetails = async (req, res) => {
    try {
        const { uid } = req.user;
        const { accountHolderName, accountNumber, bankName, branch, ifscCode } = req.body;

        // Validation
        const requiredFields = ['accountHolderName', 'accountNumber', 'bankName', 'branch', 'ifscCode'];
        const missingFields = requiredFields.filter(field => !req.body[field]);

        if (missingFields.length > 0) {
            return res.status(400).json({
                status: 'error',
                message: `Missing required fields: ${missingFields.join(', ')}`
            });
        }

        const bankDetails = {
            accountHolderName,
            accountNumber,
            bankName,
            branch,
            ifscCode,
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        };

        await vendorsCollection.doc(uid).update({
            bank_details: bankDetails,
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });

        res.json({
            status: 'success',
            message: 'Bank details updated successfully',
            data: {
                bank_details: bankDetails
            }
        });

    } catch (error) {
        console.error('Error updating vendor bank details:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to update bank details',
            error: error.message
        });
    }
};


const createVendorPackage = async (req, res) => {
    try {
        const { uid } = req.user;
        const { serviceName, packageName, price, baseGuestCount, description } = req.body;

        if (!serviceName || !packageName || price === undefined) {
            return res.status(400).json({
                status: 'error',
                message: 'serviceName, packageName and price are required'
            });
        }

        if (serviceName === 'Bawarchi' && (baseGuestCount === undefined || baseGuestCount === null)) {
            return res.status(400).json({
                status: 'error',
                message: 'baseGuestCount is required when serviceName is Bawarchi'
            });
        }

        const numericPrice = Number(price);
        if (Number.isNaN(numericPrice) || numericPrice < 0) {
            return res.status(400).json({
                status: 'error',
                message: 'price must be a non-negative number'
            });
        }

        let numericBaseGuestCount = null;
        if (baseGuestCount !== undefined && baseGuestCount !== null) {
            numericBaseGuestCount = Number(baseGuestCount);
            if (Number.isNaN(numericBaseGuestCount) || numericBaseGuestCount <= 0) {
                return res.status(400).json({
                    status: 'error',
                    message: 'baseGuestCount must be a positive number'
                });
            }
        }

        let descriptionArray = [];
        if (Array.isArray(description)) {
            descriptionArray = description.map(String);
        } else if (typeof description === 'string' && description.trim()) {
            try {
                const parsed = JSON.parse(description);
                if (Array.isArray(parsed)) {
                    descriptionArray = parsed.map(String);
                } else {
                    descriptionArray = [description.trim()];
                }
            } catch {
                descriptionArray = [description.trim()];
            }
        }

        const now = new Date().toISOString();
        const payload = {
            vendorId: uid,
            serviceName,
            packageName,
            price: numericPrice,
            description: descriptionArray,
            createdAt: now,
            updatedAt: now
        };

        if (numericBaseGuestCount !== null) {
            payload.baseGuestCount = numericBaseGuestCount;
        }

        const docRef = await vendorPackagesCollection.add(payload);

        res.status(201).json({
            status: 'success',
            message: 'Package created successfully',
            data: {
                id: docRef.id,
                ...payload
            }
        });
    } catch (error) {
        console.error('Error creating vendor package:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to create package',
            error: error.message
        });
    }
};

const getVendorPackages = async (req, res) => {
    try {
        const { uid } = req.user;
        const { serviceName } = req.query;
        const snapshot = await vendorPackagesCollection
            .where('vendorId', '==', uid)
            .get();

        let packages = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        if (serviceName) {
            packages = packages.filter(p => p.serviceName === serviceName);
        }

        packages.sort((a, b) => {
            const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return bTime - aTime;
        });

        res.json({
            status: 'success',
            count: packages.length,
            data: packages
        });
    } catch (error) {
        console.error('Error fetching vendor packages:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch packages',
            error: error.message
        });
    }
};


const getVendorPayTrack = async (req, res) => {
    try {
        const { uid } = req.user;
        const bookingsCollection = db.collection('bookings');
        const snapshot = await bookingsCollection.where('vendorId', '==', uid).get();

        if (snapshot.empty) {
            return res.json({
                status: 'success',
                totalEarnings: 0,
                count: 0,
                data: []
            });
        }

        let totalEarnings = 0;
        const bookings = snapshot.docs.map(doc => {
            const data = doc.data();
            const total = data.pricing?.totalAmount || 0;
            const advance = Math.round(total * 0.20);
            const remaining = total - advance;

            const isAdvancePaid = data.paymentStatus === 'success';
            if (isAdvancePaid) {
                totalEarnings += advance;
            }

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
                totalStatus: (data.status === 'confirmed' && isAdvancePaid) ? 'Pending' : 'Pending', // Overall status usually pending till full payment
                advance: advance,
                advanceStatus: isAdvancePaid ? 'Paid' : 'Pending',
                remaining: remaining,
                remainingStatus: 'Pending', // Handled offline usually
                createdAt: data.createdAt
            };
        });

        // Sort by newest first
        bookings.sort((a, b) => {
            const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return dateB - dateA;
        });

        res.json({
            status: 'success',
            totalEarnings: totalEarnings,
            count: bookings.length,
            data: bookings
        });

    } catch (error) {
        console.error('Error fetching vendor paytrack:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch payment track',
            error: error.message
        });
    }
};

const deleteVendorAccount = async (req, res) => {
    try {
        const { uid } = req.user;

        // 1. Delete all vendor packages
        const packagesSnapshot = await vendorPackagesCollection.where('vendorId', '==', uid).get();
        const batch = db.batch();
        packagesSnapshot.docs.forEach(doc => batch.delete(doc.ref));
        await batch.commit();

        // 2. Delete Vendor profile from Firestore
        await vendorsCollection.doc(uid).delete();

        // 3. Delete from Firebase Auth
        await admin.auth().deleteUser(uid);

        res.json({
            status: 'success',
            message: 'Vendor account and related data deleted successfully'
        });

    } catch (error) {
        console.error('Error deleting vendor account:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to delete account',
        });
    }
};

/**
 * Update FCM Token for vendor push notifications
 */
const updateFcmToken = async (req, res) => {
    try {
        const { uid } = req.user;
        const { fcmToken } = req.body;

        if (!fcmToken) return res.status(400).json({ status: 'error', message: 'Missing fcmToken' });

        await vendorsCollection.doc(uid).update({
            fcmToken,
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });

        res.json({ status: 'success', message: 'Vendor FCM Token updated' });
    } catch (error) {
        res.status(500).json({ status: 'error', message: error.message });
    }
};

module.exports = {
    getVendorProfile,
    updateVendorProfile,
    updateProfileImage,
    logoutVendor,
    getPredefinedBanks,
    updateBankDetails,
    initiateAdvertise,
    confirmAdvertise,
    createVendorPackage,
    getVendorPackages,
    getVendorPayTrack,
    deleteVendorAccount,
    updateFcmToken
};
