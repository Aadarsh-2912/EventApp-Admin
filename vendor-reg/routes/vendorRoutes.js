const express = require('express');
const router = express.Router();
const { getFirestore, getAdmin } = require('../config/firebase');
const { formatPhoneNumber } = require('../utils/smsService');

const db = getFirestore();
const admin = getAdmin();
const auth = admin.auth();
const vendorsCollection = db.collection('vendors');

const formatTimestamp = (value) => {
  if (!value) return null;
  if (typeof value.toDate === 'function') {
    return value.toDate().toISOString();
  }
  return value;
};

const formatVendor = (doc) => {
  if (!doc.exists) {
    return null;
  }

  const data = doc.data();
  // const { password, ...rest } = data; // Password removed from schema

  return {
    vendorId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt)
  };
};

const validateCoordinates = (coordinates) => {
  if (!Array.isArray(coordinates) || coordinates.length !== 2) {
    return 'businessAddress.location.coordinates must be an array of [longitude, latitude]';
  }
  const [longitude, latitude] = coordinates;
  if (longitude < -180 || longitude > 180) {
    return 'Longitude must be between -180 and 180';
  }
  if (latitude < -90 || latitude > 90) {
    return 'Latitude must be between -90 and 90';
  }
  return null;
};

const validateVendorPayload = (payload, { isUpdate = false } = {}) => {
  const errors = [];
  const requiredFields = ['name', 'businessName', 'businessAddress', 'email', 'phoneNumber', 'termsAndConditions', 'service'];

  // if (!isUpdate) {
  //   requiredFields.push('password');
  // }

  requiredFields.forEach((field) => {
    if (!isUpdate && payload[field] === undefined) {
      errors.push(`${field} is required`);
    }
  });

  if (payload.email) {
    const emailRegex = /^\S+@\S+\.\S+$/;
    if (!emailRegex.test(payload.email)) {
      errors.push('Please provide a valid email address');
    }
  }

  if (payload.businessAddress) {
    if (!payload.businessAddress.address) {
      errors.push('businessAddress.address is required');
    }
    const location = payload.businessAddress.location;
    if (!location || !location.coordinates) {
      errors.push('businessAddress.location.coordinates are required');
    } else {
      const coordError = validateCoordinates(location.coordinates);
      if (coordError) {
        errors.push(coordError);
      }
    }
  }

  return errors;
};

const findVendorByEmail = async (email) => {
  const snapshot = await vendorsCollection.where('email', '==', email).limit(1).get();
  return snapshot.empty ? null : snapshot.docs[0];
};

const findVendorByPhone = async (phoneNumber) => {
  const snapshot = await vendorsCollection.where('phoneNumber', '==', phoneNumber).limit(1).get();
  return snapshot.empty ? null : snapshot.docs[0];
};

// Validate phone number format
const validatePhoneNumber = (phoneNumber) => {
  if (!phoneNumber) return 'Phone number is required';
  // Remove all non-digit characters for validation
  const cleaned = phoneNumber.replace(/\D/g, '');
  if (cleaned.length < 10) {
    return 'Phone number must be at least 10 digits';
  }
  return null;
};

// 🔹 POST /api/vendors/signup/verify - Verify Firebase ID Token and complete vendor registration
router.post('/signup/verify', async (req, res) => {
  try {
    const { idToken, ...payload } = req.body;

    if (!idToken) {
      return res.status(400).json({
        status: 'error',
        message: 'ID Token is required'
      });
    }

    // Verify the Firebase ID Token
    let decodedToken;
    try {
      decodedToken = await auth.verifyIdToken(idToken);
    } catch (e) {
      console.error('Token verification error:', e);
      return res.status(401).json({
        status: 'error',
        message: 'Invalid or expired ID Token',
        error: e.message
      });
    }

    const { uid, phone_number, email: tokenEmail } = decodedToken;

    if (!phone_number) {
      return res.status(400).json({
        status: 'error',
        message: 'Phone number not found in ID Token. Please sign in with phone number.'
      });
    }

    // Check if vendor already exists in Firestore (by UID)
    const vendorDoc = await vendorsCollection.doc(uid).get();
    if (vendorDoc.exists) {
      return res.status(400).json({
        status: 'error',
        message: 'Vendor already registered'
      });
    }

    // Prepare data for validation
    // We enforce the phone number from the token
    const vendorData = {
      ...payload,
      phoneNumber: phone_number,
      // If email was not in token, use payload email. If in token, use token email (priority).
      email: payload.email || tokenEmail,
    };

    // Validate payload
    const errors = validateVendorPayload(vendorData);
    if (errors.length) {
      return res.status(400).json({
        status: 'error',
        message: 'Validation error',
        errors
      });
    }

    // Check if email is already in use by another vendor (in Firestore)
    // We do this after validation ensures email is present
    if (vendorData.email) {
      const existingByEmail = await findVendorByEmail(vendorData.email);
      if (existingByEmail) {
        return res.status(400).json({ status: 'error', message: 'Email already registered' });
      }
    }

    // Set Custom Claims (Enforce Vendor Role)
    await auth.setCustomUserClaims(uid, { role: 'vendor' });

    // Save to Firestore
    const timestamp = admin.firestore.FieldValue.serverTimestamp();

    // Format whatsapp number if provided
    if (vendorData.whatsappNumber) {
      vendorData.whatsappNumber = formatPhoneNumber(vendorData.whatsappNumber);
    }

    await vendorsCollection.doc(uid).set({
      ...vendorData,
      authUid: uid,
      // Ensure specific fields are set correctly
      phoneNumber: phone_number,
      phoneVerified: true,
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    res.status(201).json({
      status: 'success',
      message: 'Vendor registered successfully',
      data: {
        vendorId: uid,
        email: vendorData.email,
        phoneNumber: phone_number,
        phoneVerified: true,
      }
    });

  } catch (error) {
    console.error('Signup verification failed:', error);
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

// 🔹 POST /api/vendors/login/verify - Verify Firebase ID Token and login
router.post('/login/verify', async (req, res) => {
  try {
    const { idToken } = req.body;

    if (!idToken) {
      return res.status(400).json({
        status: 'error',
        message: 'ID Token is required'
      });
    }

    // Verify the Firebase ID Token
    let decodedToken;
    try {
      decodedToken = await auth.verifyIdToken(idToken);
    } catch (e) {
      return res.status(401).json({
        status: 'error',
        message: 'Invalid or expired ID Token',
        error: e.message
      });
    }

    // Get UID and phone number from the token
    const { uid } = decodedToken;

    // Check if vendor exists in Firestore
    const vendorDoc = await vendorsCollection.doc(uid).get();

    if (!vendorDoc.exists) {
      // It's possible the user authenticated with phone but hasn't completed signup
      return res.status(404).json({
        status: 'error',
        message: 'Vendor profile not found. If you are new, please sign up.'
      });
    }

    // Role Security Check
    if (decodedToken.role === 'customer') {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied: You are logged in as a Customer. Please use the Vendor app.'
      });
    }

    // Auto-fix: If role is missing but they are a valid vendor in DB, assign 'vendor' role
    if (decodedToken.role !== 'vendor') {
      console.log(`[Role Fix] assigning 'vendor' role to ${uid}`);
      await auth.setCustomUserClaims(uid, { role: 'vendor' });
    }

    const vendorData = vendorDoc.data();
    const vendorId = vendorDoc.id;

    // Update last login time
    try {
      await vendorsCollection.doc(vendorId).update({
        lastLoginAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (error) {
      console.warn('Failed to update last login time:', error);
    }

    res.json({
      status: 'success',
      message: 'Login successful',
      data: {
        vendor: {
          vendorId: vendorId,
          name: vendorData.name,
          businessName: vendorData.businessName,
          email: vendorData.email,
          phoneNumber: vendorData.phoneNumber,
          phoneVerified: true
        }
      }
    });

  } catch (error) {
    console.error('Login verification failed:', error);
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

// Get all vendors
router.get('/', async (req, res) => {
  try {
    const snapshot = await vendorsCollection.get();
    const vendors = snapshot.docs
      .map(formatVendor)
      .filter(Boolean);

    res.json({
      status: 'success',
      count: vendors.length,
      data: vendors
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

// Get single vendor by ID
router.get('/:id', async (req, res) => {
  try {
    const doc = await vendorsCollection.doc(req.params.id).get();
    const vendor = formatVendor(doc);

    if (!vendor) {
      return res.status(404).json({
        status: 'error',
        message: 'Vendor not found'
      });
    }

    res.json({
      status: 'success',
      data: vendor
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

// Create new vendor
router.post('/', async (req, res) => {
  try {
    const payload = req.body || {};
    const errors = validateVendorPayload(payload);

    if (errors.length) {
      return res.status(400).json({
        status: 'error',
        message: 'Validation error',
        errors
      });
    }

    const existingVendor = await findVendorByEmail(payload.email);
    if (existingVendor) {
      return res.status(400).json({
        status: 'error',
        message: 'Email already exists'
      });
    }

    // 1️⃣ Create vendor in Firebase Authentication
    // Note: This endpoint is likely administrative or legacy if not using OTP/ID Token flow
    const userRecord = await auth.createUser({
      email: payload.email,
      // password: payload.password, // Removed password
      displayName: payload.name,
      phoneNumber: payload.phoneNumber // Make sure phoneNumber is passed here for consistency
    });

    // Set Custom Claims (Enforce Vendor Role)
    await auth.setCustomUserClaims(userRecord.uid, { role: 'vendor' });

    // 2️⃣ Prepare Firestore data (exclude password)
    // const { password, ...vendorData } = payload;
    const vendorData = payload;

    const timestamp = admin.firestore.FieldValue.serverTimestamp();

    // 3️⃣ Save vendor details in Firestore
    const docRef = await vendorsCollection.doc(userRecord.uid).set({
      ...vendorData,
      authUid: userRecord.uid,
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    res.status(201).json({
      status: 'success',
      message: 'Vendor registered successfully',
      data: {
        vendorId: userRecord.uid,
        ...vendorData,
      }
    });
  } catch (error) {
    console.error('Vendor creation failed:', error);

    // Consistent Error Handling
    const errorCode = error.errorInfo ? error.errorInfo.code : error.code;
    const errorMessage = error.errorInfo ? error.errorInfo.message : error.message;

    if (errorCode === 'auth/phone-number-already-exists') {
      return res.status(400).json({ status: 'error', message: 'Phone number is already linked to an account.' });
    } else if (errorCode === 'auth/invalid-phone-number') {
      return res.status(400).json({ status: 'error', message: 'Invalid phone number format. Please use a valid international format.' });
    }

    res.status(500).json({
      status: 'error',
      message: errorMessage
    });
  }
});


// Update vendor
router.put('/:id', async (req, res) => {
  try {
    const docRef = vendorsCollection.doc(req.params.id);
    const existingDoc = await docRef.get();

    if (!existingDoc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Vendor not found'
      });
    }

    const payload = req.body || {};
    const errors = validateVendorPayload(payload, { isUpdate: true });

    if (errors.length) {
      return res.status(400).json({
        status: 'error',
        message: 'Validation error',
        errors
      });
    }

    if (payload.email) {
      const existingVendor = await findVendorByEmail(payload.email);
      if (existingVendor && existingVendor.id !== req.params.id) {
        return res.status(400).json({
          status: 'error',
          message: 'Email already exists'
        });
      }
    }

    const updateData = {
      ...payload,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    await docRef.set(updateData, { merge: true });

    const updatedDoc = await docRef.get();

    res.json({
      status: 'success',
      message: 'Vendor updated successfully',
      data: formatVendor(updatedDoc)
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

// Delete vendor
router.delete('/:id', async (req, res) => {
  try {
    const docRef = vendorsCollection.doc(req.params.id);
    const existingDoc = await docRef.get();

    if (!existingDoc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Vendor not found'
      });
    }

    await docRef.delete();

    res.json({
      status: 'success',
      message: 'Vendor deleted successfully'
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

module.exports = router;
