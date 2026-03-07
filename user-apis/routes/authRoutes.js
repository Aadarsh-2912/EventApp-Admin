const express = require('express');
const { getAuth } = require('../config/firebase');

const router = express.Router();

/**
 * @route   POST /api/user/auth/verify-token
 * @desc    Verify a Firebase ID Token and return decoded data
 * @access  Public
 */
router.post('/verify-token', async (req, res) => {
    try {
        const { idToken } = req.body;

        if (!idToken) {
            return res.status(400).json({
                status: 'error',
                message: 'ID token is required',
            });
        }

        const auth = getAuth();

        // Verify the Firebase ID token using Admin SDK
        const decodedToken = await auth.verifyIdToken(idToken);

        // Get additional user info from Firebase Auth if needed
        const userRecord = await auth.getUser(decodedToken.uid);

        res.json({
            status: 'success',
            message: 'Token verified successfully',
            data: {
                uid: decodedToken.uid,
                email: decodedToken.email,
                emailVerified: decodedToken.email_verified || false,
                name: decodedToken.name || userRecord.displayName || null,
                authTime: decodedToken.auth_time,
                issuedAt: decodedToken.iat,
                expiresAt: decodedToken.exp,
                customClaims: decodedToken,
            },
        });
    } catch (error) {
        console.error('Token verification failed:', error.message);
        res.status(401).json({
            status: 'error',
            message: 'Invalid or expired token',
            error: error.message,
        });
    }
});

/**
 * @route   GET /api/user/auth/me
 * @desc    Get current user info from token (Bearer Auth)
 * @access  Private
 */
router.get('/me', async (req, res) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({
                status: 'error',
                message: 'Missing or invalid Authorization header',
            });
        }

        const idToken = authHeader.split('Bearer ')[1].trim();
        const auth = getAuth();

        // Verify the Firebase ID token
        const decodedToken = await auth.verifyIdToken(idToken);
        const userRecord = await auth.getUser(decodedToken.uid);

        res.json({
            status: 'success',
            data: {
                uid: decodedToken.uid,
                email: decodedToken.email,
                emailVerified: decodedToken.email_verified || false,
                name: decodedToken.name || userRecord.displayName || null,
                photoURL: userRecord.photoURL || null,
                phoneNumber: userRecord.phoneNumber || null,
                disabled: userRecord.disabled || false,
                metadata: {
                    creationTime: userRecord.metadata.creationTime,
                    lastSignInTime: userRecord.metadata.lastSignInTime,
                },
            },
        });
    } catch (error) {
        console.error('Token verification failed:', error.message);
        res.status(401).json({
            status: 'error',
            message: 'Invalid or expired token',
            error: error.message,
        });
    }
});

module.exports = router;
