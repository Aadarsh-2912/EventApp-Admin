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
            lastLogoutAt: new Date()
        });

        res.status(200).json({ status: 'success', message: 'Logged out successfully' });
    } catch (error) {
        console.error('Error logging out user:', error);
        res.status(500).json({ status: 'error', message: error.message });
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
        const { email, name, phoneNumber, dateOfBirth, password, referralCode } = req.body;

        if (!email || !name || !phoneNumber || !password) {
            return res.status(400).json({ status: 'error', message: 'Email, name, phone number, and password are required' });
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

        // Validate Referral Code (from Vendors)
        let referredBy = null;
        if (referralCode) {
            const vendorRefSnapshot = await db.collection('vendors').where('referralCode', '==', referralCode.toUpperCase()).limit(1).get();
            if (!vendorRefSnapshot.empty) {
                referredBy = {
                    uid: vendorRefSnapshot.docs[0].id,
                    code: referralCode.toUpperCase(),
                    type: 'vendor'
                };
            } else {
                return res.status(400).json({ status: 'error', message: 'Invalid referral code' });
            }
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
            password, // Stored temporarily to be set in Firebase Auth upon verification
            profileImage: profileImageUrl,
            role: 'user',
            referredBy: referredBy,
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

        // 4. Set Custom Claims (Enforce User Role) and Update Password in Auth
        await auth.setCustomUserClaims(uid, { role: 'user' });

        if (userData.password) {
            await auth.updateUser(uid, {
                password: userData.password,
                displayName: userData.name,
                email: userData.email
            });
        }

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
const login = async (req, res) => {
    try {
        const db = getFirestore();
        const auth = getAuth();
        const { email, password, idToken } = req.body;

        let uid;
        let decodedToken;

        // 1. Handle Authentication
        if (idToken) {
            // Option A: Client-side already logged in, sent token
            try {
                decodedToken = await auth.verifyIdToken(idToken);
                uid = decodedToken.uid;
            } catch (e) {
                return res.status(401).json({ status: 'error', message: 'Invalid or expired ID Token', error: e.message });
            }
        } else if (email && password) {
            // Option B: Backend-side Email/Password login via REST API
            const apiKey = process.env.FIREBASE_WEB_API_KEY;
            if (!apiKey) {
                return res.status(500).json({ status: 'error', message: 'Backend not configured for password sign-in' });
            }

            try {
                const response = await axios.post(
                    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`,
                    { email, password, returnSecureToken: true }
                );
                uid = response.data.localId;
            } catch (e) {
                const errMsg = e.response?.data?.error?.message || e.message;
                return res.status(401).json({ status: 'error', message: 'Invalid email or password', details: errMsg });
            }
        } else {
            return res.status(400).json({ status: 'error', message: 'Email/Password or ID Token is required' });
        }

        // 2. Retrieve User Data
        const userDoc = await db.collection('users').doc(uid).get();
        if (!userDoc.exists) {
            return res.status(404).json({ status: 'error', message: 'User profile not found. Please sign up first.' });
        }

        // 3. Ensure Custom Claims (if token was verified)
        if (decodedToken && decodedToken.role !== 'user') {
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

module.exports = {
    getUserProfile,
    logoutUser,
    signupInitiate,
    signupVerify,
    login,
    updatePermissions
};
