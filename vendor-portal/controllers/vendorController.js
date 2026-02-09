const { getFirestore, getAdmin } = require('../config/firebase');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const vendorsCollection = db.collection('vendors');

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

const getVendorProfile = async (req, res) => {
    try {
        const { uid } = req.user;

        const doc = await vendorsCollection.doc(uid).get();

        if (!doc.exists) {
            return res.status(404).json({
                status: 'error',
                message: 'Vendor profile not found'
            });
        }

        const vendorData = doc.data();

        // Remove sensitive data if necessary (though usually vendor sees their own data)
        // const { password, ...safeData } = vendorData; 

        res.json({
            status: 'success',
            data: {
                vendorId: doc.id,
                ...vendorData,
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


const updateVendorProfile = async (req, res) => {
    try {
        const { uid } = req.user;
        const updates = req.body;

        // Prevent updating critical fields that shouldn't be changed directly or require special handling
        const forbiddenUpdates = ['vendorId', 'authUid', 'createdAt', 'role', 'service', 'phoneNumber', 'whatsappNumber', 'service_status', 'profile_img', 'bank_details']; // Service usually changed via admin or specific flow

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


module.exports = {
    getVendorProfile,
    updateVendorProfile,
    updateProfileImage,
    logoutVendor,
    getPredefinedBanks,
    updateBankDetails
};
