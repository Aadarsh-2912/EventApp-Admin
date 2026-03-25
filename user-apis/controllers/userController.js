const { getFirestore, getAuth, getStorage } = require('../config/firebase');
const { v4: uuidv4 } = require('uuid');
const axios = require('axios');

// Utility to upload profile image to Firebase Storage
const uploadProfileImage = async (file, userId) => {
    try {
        const storage = getStorage();
        const bucket = storage.bucket();
        const folder = 'user_profiles';
        const filename = `${userId}_${Date.now()}_${file.originalname}`;
        const fileRef = bucket.file(`${folder}/${filename}`);

        await fileRef.save(file.buffer, {
            metadata: { contentType: file.mimetype },
        });

        // Some environments might not support makePublic depending on bucket settings
        // But for this project's pattern:
        try {
            await fileRef.makePublic();
            return fileRef.publicUrl();
        } catch (e) {
            console.warn('Could not make file public, returning fallback URL');
            return `https://storage.googleapis.com/${bucket.name}/${folder}/${filename}`;
        }
    } catch (error) {
        console.error('Error uploading profile image:', error);
        return null;
    }
};

// Utility to format phone number (similar to vendor-reg)
const formatPhoneNumber = (phoneNumber) => {
    if (!phoneNumber) return null;
    let cleaned = phoneNumber.replace(/\D/g, '');
    if (!cleaned.startsWith('+')) {
        // Assume +91 for 10 digit numbers if not starting with +
        if (cleaned.length === 10) {
            cleaned = '91' + cleaned;
        }
        cleaned = '+' + cleaned;
    }
    return cleaned;
};

// Get User Profile (Protected Route)
const getUserProfile = async (req, res) => {
    try {
        const { uid } = req.user; // Set by authMiddleware
        const db = getFirestore();
        const userDoc = await db.collection('users').doc(uid).get();

        if (!userDoc.exists) {
            return res.status(404).json({ status: 'error', message: 'User profile not found' });
        }

        res.status(200).json({ status: 'success', data: { userId: uid, ...userDoc.data() } });
    } catch (error) {
        console.error('Error fetching profile:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

const logoutUser = async (req, res) => {
    try {
        const { uid } = req.user; // Set by authMiddleware
        const db = getFirestore();

        await db.collection('users').doc(uid).update({
            lastLogoutAt: new Date(),
            fcmToken: null // Optionally clear token on logout
        });

        res.status(200).json({ status: 'success', message: 'Logged out successfully' });
    } catch (error) {
        console.error('Error logging out user:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

/**
 * Update FCM Token for push notifications
 */
const updateFcmToken = async (req, res) => {
    try {
        const { uid } = req.user;
        const { fcmToken } = req.body;

        if (!fcmToken) return res.status(400).json({ error: 'Missing fcmToken' });

        const db = getFirestore();
        await db.collection('users').doc(uid).update({
            fcmToken,
            updatedAt: new Date().toISOString()
        });

        res.json({ status: 'success', message: 'FCM Token updated' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};


// --- NEW VENDOR-PATTERN AUTH FLOWS ---

/**
 * @route   POST /api/user/signup/initiate
 * @desc    Initiate user signup (Validate details)
 */
const signupInitiate = async (req, res) => {
    try {
        const db = getFirestore();
        const { email, name, phoneNumber, dateOfBirth } = req.body;

        if (!email || !name || !phoneNumber) {
            return res.status(400).json({ status: 'error', message: 'Email, name, and phone number are required' });
        }

        const formattedPhone = formatPhoneNumber(phoneNumber);

        // Check if user already exists
        const snapshotByEmail = await db.collection('users').where('email', '==', email).limit(1).get();
        if (!snapshotByEmail.empty) {
            return res.status(400).json({ status: 'error', message: 'Email already registered' });
        }

        const snapshotByPhone = await db.collection('users').where('phoneNumber', '==', formattedPhone).limit(1).get();
        if (!snapshotByPhone.empty) {
            return res.status(400).json({ status: 'error', message: 'Phone number already registered' });
        }

        const tempSignupId = uuidv4();

        // Handle Profile Image Upload if provided via multer
        let profileImageUrl = null;
        if (req.file) {
            profileImageUrl = await uploadProfileImage(req.file, tempSignupId);
        }

        // Use _temp_signups collection similar to vendor-reg
        await db.collection('_temp_signups').doc(tempSignupId).set({
            email,
            name,
            phoneNumber: formattedPhone,
            dateOfBirth: dateOfBirth || null,
            profileImage: profileImageUrl,
            role: 'user',
            permissions: {
                location: false,
                notification: false,
                gallery: false
            },
            expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes
            createdAt: new Date()
        });

        res.json({
            status: 'success',
            message: 'Details validated. Please proceed with Firebase SMS verification.',
            data: {
                phoneNumber: formattedPhone,
                tempSignupId,
                profileImage: profileImageUrl
            }
        });

    } catch (error) {
        console.error('Signup initiation failed:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

/**
 * @route   POST /api/user/users/signup/verify
 * @desc    Verify Firebase ID Token and complete user registration
 */
const signupVerify = async (req, res) => {
    try {
        const db = getFirestore();
        const auth = getAuth();
        const { idToken, tempSignupId } = req.body;

        if (!idToken || !tempSignupId) {
            return res.status(400).json({ status: 'error', message: 'ID Token and tempSignupId are required' });
        }

        // 1. Verify Token
        let decodedToken;
        try {
            decodedToken = await auth.verifyIdToken(idToken);
        } catch (e) {
            return res.status(401).json({ status: 'error', message: 'Invalid or expired Firebase ID Token', error: e.message });
        }

        const { uid, phone_number } = decodedToken;

        // 2. Retrieve temporary signup data
        const tempSignupDoc = await db.collection('_temp_signups').doc(tempSignupId).get();
        if (!tempSignupDoc.exists) {
            return res.status(400).json({ status: 'error', message: 'Signup session not found or expired' });
        }

        const userData = tempSignupDoc.data();

        // 3. Safety Check: phone number from token matches signup data
        if (formatPhoneNumber(phone_number) !== formatPhoneNumber(userData.phoneNumber)) {
            return res.status(400).json({ status: 'error', message: 'Phone number mismatch.' });
        }

        // 4. Set Custom Claims (Enforce User Role) and Update Profile in Auth
        await auth.setCustomUserClaims(uid, { role: 'user' });

        await auth.updateUser(uid, {
            displayName: userData.name,
            email: userData.email
        });

        // 5. Save to Firestore users collection
        const finalUserData = {
            ...userData,
            authUid: uid,
            createdAt: new Date(),
            updatedAt: new Date(),
            phoneVerified: true
        };
        delete finalUserData.expiresAt;
        delete finalUserData.password; // Don't store plain text password in Firestore

        await db.collection('users').doc(uid).set(finalUserData);

        // 6. Cleanup
        await db.collection('_temp_signups').doc(tempSignupId).delete();

        res.status(201).json({
            status: 'success',
            message: 'User registered successfully',
            data: {
                userId: uid,
                ...finalUserData
            }
        });

    } catch (error) {
        console.error('Signup verification failed:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};


// Unified Login Endpoint
/**
 * @route   POST /api/user/login/initiate
 * @desc    Initiate user login (Check account exists)
 */
const loginInitiate = async (req, res) => {
    try {
        const db = getFirestore();
        const { phoneNumber } = req.body;

        if (!phoneNumber) {
            return res.status(400).json({ status: 'error', message: 'Phone number is required' });
        }

        const formattedPhone = formatPhoneNumber(phoneNumber);

        // Check if user exists
        const snapshot = await db.collection('users').where('phoneNumber', '==', formattedPhone).limit(1).get();
        if (snapshot.empty) {
            return res.status(404).json({ status: 'error', message: 'No account found with this phone number. Please sign up first.' });
        }

        res.json({
            status: 'success',
            message: 'Account exists. Please proceed with Firebase SMS verification.'
        });

    } catch (error) {
        console.error('Login initiation failed:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

/**
 * @route   POST /api/user/login/verify
 * @desc    Verify ID Token and login
 */
const login = async (req, res) => {
    try {
        const db = getFirestore();
        const auth = getAuth();
        const { idToken } = req.body;

        if (!idToken) {
            return res.status(400).json({ status: 'error', message: 'Firebase ID Token is required' });
        }

        // 1. Verify Token
        let decodedToken;
        try {
            decodedToken = await auth.verifyIdToken(idToken);
        } catch (e) {
            return res.status(401).json({ status: 'error', message: 'Invalid or expired Firebase ID Token', error: e.message });
        }

        const { uid } = decodedToken;

        // 2. Retrieve User Data
        const userDoc = await db.collection('users').doc(uid).get();
        if (!userDoc.exists) {
            return res.status(404).json({ status: 'error', message: 'User profile not found. Please sign up first.' });
        }

        // 3. Ensure Custom Claims
        if (decodedToken.role !== 'user') {
            await auth.setCustomUserClaims(uid, { role: 'user' });
        }

        // 4. Update last login
        await db.collection('users').doc(uid).update({
            lastLoginAt: new Date(),
            updatedAt: new Date()
        });

        res.json({
            status: 'success',
            message: 'Login successful',
            data: {
                userId: uid,
                ...userDoc.data()
            }
        });

    } catch (error) {
        console.error('Login failed:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

/**
 * @route   PATCH /api/user/users/permissions
 * @desc    Update user permissions (location, notification, gallery)
 * @access  Private
 */
const updatePermissions = async (req, res) => {
    try {
        const db = getFirestore();
        const { uid } = req.user; // From authMiddleware
        const { location, notification, gallery } = req.body;

        const userRef = db.collection('users').doc(uid);
        const userDoc = await userRef.get();

        if (!userDoc.exists) {
            return res.status(404).json({ status: 'error', message: 'User not found' });
        }

        const currentPermissions = userDoc.data().permissions || {};

        const newPermissions = {
            location: location !== undefined ? !!location : currentPermissions.location || false,
            notification: notification !== undefined ? !!notification : currentPermissions.notification || false,
            gallery: gallery !== undefined ? !!gallery : currentPermissions.gallery || false
        };

        await userRef.update({
            permissions: newPermissions,
            updatedAt: new Date()
        });

        res.json({
            status: 'success',
            message: 'Permissions updated successfully',
            permissions: newPermissions
        });

    } catch (error) {
        console.error('Error updating permissions:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

const deleteUserAccount = async (req, res) => {
    try {
        const db = getFirestore();
        const { uid } = req.user;
        const admin = getAdmin();

        // 1. Delete Firestore user document
        await db.collection('users').doc(uid).delete();

        // 2. Delete from Firebase Auth
        await admin.auth().deleteUser(uid);

        res.json({
            status: 'success',
            message: 'User account deleted successfully'
        });

    } catch (error) {
        console.error('Error deleting user account:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

const getUserReviews = async (req, res) => {
    try {
        const db = getFirestore();
        const { uid } = req.user;

        const snapshot = await db.collection('vendorReviews')
            .where('userId', '==', uid)
            .get();

        if (snapshot.empty) {
            return res.json({
                status: 'success',
                count: 0,
                data: []
            });
        }

        const reviews = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        // Enrich with vendor details (businessName/name)
        const enrichedReviews = await Promise.all(reviews.map(async (review) => {
            const vendorDoc = await db.collection('vendors').doc(review.vendorId).get();
            const vendorData = vendorDoc.exists ? vendorDoc.data() : null;
            return {
                ...review,
                vendorName: vendorData ? (vendorData.businessName || vendorData.name) : 'Unknown Vendor'
            };
        }));

        // Sort newest first
        enrichedReviews.sort((a, b) => {
            const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return bTime - aTime;
        });

        res.json({
            status: 'success',
            count: enrichedReviews.length,
            data: enrichedReviews
        });

    } catch (error) {
        console.error('Error fetching user reviews:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

/**
 * @route   DELETE /api/user/reviews/:reviewId
 * @desc    Delete a review created by the authenticated user
 * @access  Private
 */
const deleteReview = async (req, res) => {
    try {
        const db = getFirestore();
        const { uid } = req.user;
        const { reviewId } = req.params;

        if (!reviewId) {
            return res.status(400).json({ status: 'error', message: 'Missing reviewId in path' });
        }

        const reviewRef = db.collection('vendorReviews').doc(reviewId);
        const reviewDoc = await reviewRef.get();

        if (!reviewDoc.exists) {
            return res.status(404).json({ status: 'error', message: 'Review not found' });
        }

        if (reviewDoc.data().userId !== uid) {
            return res.status(403).json({ status: 'error', message: 'Forbidden: You can only delete your own reviews' });
        }

        await reviewRef.delete();

        res.json({
            status: 'success',
            message: 'Review deleted successfully'
        });

    } catch (error) {
        console.error('Error deleting review:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

module.exports = {
    getUserProfile,
    logoutUser,
    signupInitiate,
    signupVerify,
    loginInitiate,
    login,
    updatePermissions,
    deleteUserAccount,
    getUserReviews,
    deleteReview,
    updateFcmToken
};
