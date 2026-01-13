const express = require('express');
const router = express.Router();
const { getFirestore, getAdmin } = require('../config/firebase');
const { formatPhoneNumber, sendOTP } = require('../utils/smsService');

const db = getFirestore();
const admin = getAdmin();
const auth = admin.auth();
const vendorsCollection = db.collection('vendors');
const signupTempCollection = db.collection('_vendor_signup_temp');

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

// 🔹 POST /api/vendors/signup/initiate - Initiate vendor registration with OTP
router.post('/signup/initiate', async (req, res) => {
  try {
    const payload = req.body;

    // 1. Validate payload
    const errors = validateVendorPayload(payload);
    if (errors.length) {
      return res.status(400).json({
        status: 'error',
        message: 'Validation error',
        errors
      });
    }

    // 2. Check existence (Email and Phone)
    const existingEmail = await findVendorByEmail(payload.email);
    if (existingEmail) {
      return res.status(400).json({ status: 'error', message: 'Email already registered' });
    }

    const existingPhone = await findVendorByPhone(payload.phoneNumber);
    if (existingPhone) {
      return res.status(400).json({ status: 'error', message: 'Phone number already registered' });
    }

    // 3. Generate OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();

    // 4. Save to temporary collection
    const signupData = {
      ...payload,
      otp,
      otpCreatedAt: admin.firestore.FieldValue.serverTimestamp(),
      attempts: 0
    };

    const tempDoc = await signupTempCollection.add(signupData);

    // 5. Send OTP
    const smsResult = await sendOTP(payload.phoneNumber, otp);
    if (!smsResult.success) {
      // Cleanup if SMS fails
      await tempDoc.delete();
      return res.status(500).json({ status: 'error', message: 'Failed to send OTP' });
    }

    res.status(200).json({
      status: 'success',
      message: 'OTP sent successfully',
      data: {
        tempSignupId: tempDoc.id
      }
    });

  } catch (error) {
    console.error('Signup initiate error:', error);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// 🔹 POST /api/vendors/signup/verify - Verify OTP and create vendor
router.post('/signup/verify', async (req, res) => {
  try {
    const { phoneNumber, otp, tempSignupId } = req.body;

    if (!phoneNumber || !otp || !tempSignupId) {
      return res.status(400).json({ status: 'error', message: 'Missing required fields' });
    }

    // 1. Retrieve temp data
    const tempDocRef = signupTempCollection.doc(tempSignupId);
    const tempDoc = await tempDocRef.get();

    if (!tempDoc.exists) {
      return res.status(400).json({ status: 'error', message: 'Invalid signup session' });
    }

    const tempData = tempDoc.data();

    // 2. Verify Phone Number matches
    if (tempData.phoneNumber !== phoneNumber) {
      return res.status(400).json({ status: 'error', message: 'Phone number does not match request' });
    }

    // 3. Verify OTP
    if (tempData.otp !== otp) {
      return res.status(400).json({ status: 'error', message: 'Invalid OTP' });
    }

    // Check expiry (e.g. 10 mins)
    const now = new Date();
    // Handling Firestore Timestamp vs Date object
    const otpTime = tempData.otpCreatedAt.toDate ? tempData.otpCreatedAt.toDate() : new Date(tempData.otpCreatedAt);
    const diffMins = (now - otpTime) / 60000;

    if (diffMins > 10) {
      return res.status(400).json({ status: 'error', message: 'OTP expired' });
    }

    // 4. Create Firebase User
    let userRecord;
    try {
      userRecord = await auth.createUser({
        email: tempData.email,
        phoneNumber: tempData.phoneNumber, // Requires E.164 format
        displayName: tempData.name,
        verified: true
      });
    } catch (firebaseError) {
      const errorCode = firebaseError.errorInfo ? firebaseError.errorInfo.code : firebaseError.code;
      if (errorCode === 'auth/phone-number-already-exists') {
        return res.status(400).json({ status: 'error', message: 'Phone number is already linked to an account.' });
      }
      console.error('Firebase create user error:', firebaseError);
      return res.status(400).json({
        status: 'error',
        message: 'Failed to create account: ' + firebaseError.message
      });
    }

    // 5. Set Custom Claims
    await auth.setCustomUserClaims(userRecord.uid, { role: 'vendor' });

    // 6. Move to Vendors Collection
    const vendorData = {
      name: tempData.name,
      businessName: tempData.businessName,
      businessAddress: tempData.businessAddress,
      email: tempData.email,
      phoneNumber: tempData.phoneNumber,
      termsAndConditions: tempData.termsAndConditions,
      service: tempData.service,
      whatsappNumber: tempData.whatsappNumber ? formatPhoneNumber(tempData.whatsappNumber) : null,
      authUid: userRecord.uid,
      phoneVerified: true,
      lastLoginAt: admin.firestore.FieldValue.serverTimestamp(),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    await vendorsCollection.doc(userRecord.uid).set(vendorData);

    // 7. Generate Custom Token for Login
    const token = await auth.createCustomToken(userRecord.uid, { role: 'vendor' });

    // 8. Cleanup
    await tempDocRef.delete();

    res.status(201).json({
      status: 'success',
      message: 'Vendor registered successfully',
      data: {
        token,
        vendor: {
          vendorId: userRecord.uid,
          ...vendorData
        }
      }
    });

  } catch (error) {
    console.error('Signup verify error:', error);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// 🔹 POST /api/vendors/login/initiate - Initiate login with OTP
router.post('/login/initiate', async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    if (!phoneNumber) {
      return res.status(400).json({ status: 'error', message: 'Phone number is required' });
    }

    // 1. Check if vendor exists
    const vendorDoc = await findVendorByPhone(phoneNumber);
    if (!vendorDoc) {
      return res.status(404).json({ status: 'error', message: 'Vendor not found' });
    }

    // 2. Generate OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();

    // 3. Store OTP in a dedicated collection for login challenges based on Phone Number
    const loginChallengeRef = db.collection('_vendor_login_challenges').doc(phoneNumber);
    await loginChallengeRef.set({
      otp,
      expiresAt: Date.now() + 10 * 60 * 1000, // 10 mins
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });

    // 4. Send OTP
    const smsResult = await sendOTP(phoneNumber, otp);
    if (!smsResult.success) {
      return res.status(500).json({ status: 'error', message: 'Failed to send OTP' });
    }

    res.status(200).json({
      status: 'success',
      message: 'OTP sent successfully'
    });

  } catch (error) {
    console.error('Login initiate error:', error);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// 🔹 POST /api/vendors/login/verify - Verify Login OTP
router.post('/login/verify', async (req, res) => {
  try {
    const { phoneNumber, otp } = req.body;
    if (!phoneNumber || !otp) {
      return res.status(400).json({ status: 'error', message: 'Phone number and OTP are required' });
    }

    // 1. Retrieve OTP
    const loginChallengeRef = db.collection('_vendor_login_challenges').doc(phoneNumber);
    const challengeDoc = await loginChallengeRef.get();

    if (!challengeDoc.exists) {
      return res.status(400).json({ status: 'error', message: 'No login request found' });
    }

    const challengeData = challengeDoc.data();

    // 2. Check Expiry
    if (Date.now() > challengeData.expiresAt) {
      return res.status(400).json({ status: 'error', message: 'OTP expired' });
    }

    // 3. Check OTP
    if (challengeData.otp !== otp) {
      return res.status(400).json({ status: 'error', message: 'Invalid OTP' });
    }

    // 4. Get Vendor Data
    const vendorDoc = await findVendorByPhone(phoneNumber);
    if (!vendorDoc) {
      return res.status(404).json({ status: 'error', message: 'Vendor not found' });
    }
    const vendorData = vendorDoc.data();
    const uid = vendorDoc.id;

    // 5. Generate Custom Token
    const token = await auth.createCustomToken(uid, { role: 'vendor' });

    // 6. Cleanup OTP
    await loginChallengeRef.delete();

    // 7. Update Last Login
    await vendorsCollection.doc(uid).update({
      lastLoginAt: admin.firestore.FieldValue.serverTimestamp()
    });

    res.json({
      status: 'success',
      message: 'Login successful',
      data: {
        token,
        vendor: {
          vendorId: uid,
          ...vendorData
        }
      }
    });

  } catch (error) {
    console.error('Login verify error:', error);
    res.status(500).json({ status: 'error', message: error.message });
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
    const userRecord = await auth.createUser({
      email: payload.email,
      // password: payload.password, // Removed password
      displayName: payload.name,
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
    res.status(500).json({
      status: 'error',
      message: error.message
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
