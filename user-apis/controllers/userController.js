const { getFirestore, getAuth } = require('../config/firebase');

// Create User (Signup with OTP/Token verification)
const signup = async (req, res) => {
    try {
        const db = getFirestore();
        const auth = getAuth();
        const { idToken, email, name, dateOfBirth, profileImage, phoneNumber } = req.body;

        if (!idToken) {
            return res.status(400).json({ error: 'ID Token is required' });
        }

        // Verify ID Token
        let decodedToken;
        try {
            decodedToken = await auth.verifyIdToken(idToken);
        } catch (e) {
            console.error('Token verification error:', e);
            return res.status(401).json({ error: 'Invalid or expired ID Token', details: e.message });
        }

        const { uid, phone_number } = decodedToken;

        // Use phone number from token (trusted) or from body (if different auth method used but phone provided)
        const finalPhoneNumber = phone_number || phoneNumber;

        if (!finalPhoneNumber) {
            return res.status(400).json({ error: 'Phone number is required.' });
        }

        const userRef = db.collection('users').doc(uid);
        const userDoc = await userRef.get();

        if (userDoc.exists) {
            return res.status(400).json({ error: 'User already registered' });
        }

        const userData = {
            email,
            name: name || '',
            phoneNumber: finalPhoneNumber,
            dateOfBirth: dateOfBirth || '',
            profileImage: profileImage || null, // Optional, null if not provided
            createdAt: new Date(),
            updatedAt: new Date()
        };

        // Set Custom Claims (Role: user)
        await auth.setCustomUserClaims(uid, { role: 'user' });

        await userRef.set(userData);

        res.status(201).json({ message: 'User registered successfully', userId: uid, ...userData });
    } catch (error) {
        console.error('Error in signup:', error);
        res.status(500).json({ error: error.message });
    }
};

// Signin (Get Profile essentially, but explicit endpoint for testing flow)
// Signin (Verify ID Token and Login)
const signin = async (req, res) => {
    try {
        const db = getFirestore();
        const auth = getAuth();
        const { idToken } = req.body;

        if (!idToken) {
            return res.status(400).json({ error: 'ID Token is required' });
        }

        // Verify ID Token
        let decodedToken;
        try {
            decodedToken = await auth.verifyIdToken(idToken);
        } catch (e) {
            return res.status(401).json({ error: 'Invalid or expired ID Token', details: e.message });
        }

        const { uid } = decodedToken;

        const userDoc = await db.collection('users').doc(uid).get();

        if (!userDoc.exists) {
            return res.status(404).json({ error: 'User profile not found. Please sign up first.' });
        }

        // Set Custom Claims if missing (Role: user)
        if (decodedToken.role !== 'user') {
            await auth.setCustomUserClaims(uid, { role: 'user' });
        }

        // Update last login
        await db.collection('users').doc(uid).update({
            lastLoginAt: new Date()
        });

        res.status(200).json({
            message: 'Signin successful',
            userId: uid,
            ...userDoc.data()
        });
    } catch (error) {
        console.error('Error in signin:', error);
        res.status(500).json({ error: error.message });
    }
};

// Get User Profile (Protected Route)
const getUserProfile = async (req, res) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized. Missing Bearer Token.' });
        }

        const idToken = authHeader.split('Bearer ')[1];
        const auth = getAuth();

        let decodedToken;
        try {
            decodedToken = await auth.verifyIdToken(idToken);
        } catch (e) {
            return res.status(401).json({ error: 'Invalid Token', details: e.message });
        }

        const { uid } = decodedToken;
        const db = getFirestore();
        const userDoc = await db.collection('users').doc(uid).get();

        if (!userDoc.exists) {
            return res.status(404).json({ error: 'User profile not found' });
        }

        res.status(200).json({ userId: uid, ...userDoc.data() });
    } catch (error) {
        console.error('Error fetching profile:', error);
        res.status(500).json({ error: error.message });
    }
};


const logoutUser = async (req, res) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized. Missing Bearer Token.' });
        }

        const idToken = authHeader.split('Bearer ')[1];
        const auth = getAuth();

        let decodedToken;
        try {
            decodedToken = await auth.verifyIdToken(idToken);
        } catch (e) {
            // Even if token is invalid, we can consider them 'logged out' from client perspective, 
            // but we can't update DB.
            return res.status(200).json({ message: 'Logged out successfully (Token was invalid)' });
        }

        const { uid } = decodedToken;
        const db = getFirestore();

        await db.collection('users').doc(uid).update({
            lastLogoutAt: new Date()
        });

        res.status(200).json({ message: 'Logged out successfully' });
    } catch (error) {
        console.error('Error logging out user:', error);
        res.status(500).json({ error: error.message });
    }
};

module.exports = {
    signup,
    signin,
    getUserProfile,
    logoutUser
};
