const express = require('express');
const { getAdmin } = require('../config/firebase');

const router = express.Router();

// 🔹 Verify Firebase ID Token
// Mobile app should handle login and send the ID token here for verification
router.post('/verify-token', async (req, res) => {
  try {
    const { idToken } = req.body;

    if (!idToken) {
      return res.status(400).json({
        status: 'error',
        message: 'ID token is required',
      });
    }

    const admin = getAdmin();
    
    // Verify the Firebase ID token using Admin SDK
    const decodedToken = await admin.auth().verifyIdToken(idToken);

    // Get additional user info from Firebase Auth
    const userRecord = await admin.auth().getUser(decodedToken.uid);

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
        // Include any custom claims if present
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

// 🔹 Get user info from token (alternative endpoint)
// This endpoint expects the token in Authorization header (like the middleware)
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
    const admin = getAdmin();

    // Verify the Firebase ID token
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    const userRecord = await admin.auth().getUser(decodedToken.uid);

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
