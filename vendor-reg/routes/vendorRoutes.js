const express = require('express');
const router = express.Router();
const { getFirestore, getAdmin } = require('../config/firebase');
const { v4: uuidv4 } = require('uuid');
const { formatPhoneNumber, sendOTP } = require('../utils/smsService');
const verifyToken = require('../middlewares/verifyToken');


const db = getFirestore();
const admin = getAdmin();
const auth = admin.auth();
const vendorsCollection = db.collection('vendors');
const otpCollection = db.collection('_otp_verifications');
const tempSignupCollection = db.collection('_temp_signups');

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
    dateOfBirth: formatTimestamp(data.dateOfBirth),
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
    profile_img: data.profile_img || null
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
  const requiredFields = ['name', 'businessName', 'businessAddress', 'email', 'phoneNumber', 'termsAndConditions'];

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

// 🔹 POST /api/vendors/signup/initiate - Initiate vendor signup (Validate details)
router.post('/signup/initiate', async (req, res) => {
  try {
    const payload = req.body || {};

    // Validate payload
    const errors = validateVendorPayload(payload);
    if (errors.length) {
      return res.status(400).json({
        status: 'error',
        message: 'Validation error',
        errors
      });
    }

    // Check if vendor already exists in Firestore (by email or phone)
    if (payload.email) {
      const existingByEmail = await findVendorByEmail(payload.email);
      if (existingByEmail) {
        return res.status(400).json({ status: 'error', message: 'Email already registered' });
      }
    }

    const formattedPhone = formatPhoneNumber(payload.phoneNumber);
    const existingByPhone = await findVendorByPhone(formattedPhone);
    if (existingByPhone) {
      return res.status(400).json({ status: 'error', message: 'Phone number already registered' });
    }

    const tempSignupId = uuidv4();

    // Store temporary signup data (valid for 30 mins)
    await tempSignupCollection.doc(tempSignupId).set({
      ...payload,
      phoneNumber: formattedPhone,
      dateOfBirth: payload.dateOfBirth || null,
      gender: payload.gender || null,
      profile_img: null,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });

    res.json({
      status: 'success',
      message: 'Details validated. Please proceed with Firebase Phone Verification.',
      data: {
        phoneNumber: formattedPhone,
        tempSignupId
      }
    });

  } catch (error) {
    console.error('Signup initiation failed:', error);
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

// 🔹 POST /api/vendors/signup/verify - Verify Firebase SMS and complete vendor registration
router.post('/signup/verify', async (req, res) => {
  try {
    const { idToken, tempSignupId } = req.body;

    if (!idToken || !tempSignupId) {
      return res.status(400).json({
        status: 'error',
        message: 'ID Token and tempSignupId are required'
      });
    }

    // 1. Verify the Firebase ID Token (Sent from mobile app after SMS verification)
    let decodedToken;
    try {
      decodedToken = await auth.verifyIdToken(idToken);
    } catch (e) {
      console.error('Token verification error:', e);
      return res.status(401).json({
        status: 'error',
        message: 'Invalid or expired Firebase ID Token',
        error: e.message
      });
    }

    const { uid, phone_number } = decodedToken;

    if (!phone_number) {
      return res.status(400).json({
        status: 'error',
        message: 'Phone number not found in ID Token.'
      });
    }

    // 2. Retrieve temporary signup data
    const tempSignupDoc = await tempSignupCollection.doc(tempSignupId).get();
    if (!tempSignupDoc.exists) {
      return res.status(400).json({ status: 'error', message: 'Signup session not found or expired' });
    }

    const vendorData = tempSignupDoc.data();

    // Safety: Verify the phone number in the token matches the one in the signup data
    if (formatPhoneNumber(phone_number) !== formatPhoneNumber(vendorData.phoneNumber)) {
      return res.status(400).json({ status: 'error', message: 'Phone number mismatch. Please verify the correct number.' });
    }

    // 3. Set Custom Claims (Enforce Vendor Role) on the user who just verified their phone
    await auth.setCustomUserClaims(uid, { role: 'vendor' });

    // 4. Save to Firestore vendors collection
    const timestamp = admin.firestore.FieldValue.serverTimestamp();

    // Set whatsappNumber: use provided value (formatted) or default to phone number
    const verifiedPhone = formatPhoneNumber(phone_number);
    vendorData.whatsappNumber = (vendorData.whatsappNumber && typeof vendorData.whatsappNumber === 'string')
      ? formatPhoneNumber(vendorData.whatsappNumber)
      : verifiedPhone;

    await vendorsCollection.doc(uid).set({
      ...vendorData,
      authUid: uid,
      phoneNumber: formatPhoneNumber(phone_number),
      phoneVerified: true,
      service: null,
      is_onboarded: false,
      service_status: false,
      adminVerified: false,
      Advertise: false,
      advertiseUntil: null,
      profile_img: null,
      updatedAt: timestamp,
      createdAt: vendorData.createdAt || timestamp
    });

    // 5. Cleanup
    await tempSignupCollection.doc(tempSignupId).delete();

    res.status(201).json({
      status: 'success',
      message: 'Vendor registered successfully',
      data: {
        vendorId: uid,
        new_user: true,
        email: vendorData.email,
        phoneNumber: phone_number,
        phoneVerified: true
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

// 🔹 POST /api/vendors/signup/resend-otp - Resend OTP
router.post('/signup/resend-otp', async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    if (!phoneNumber) {
      return res.status(400).json({ status: 'error', message: 'Phone number is required' });
    }

    const formattedPhone = formatPhoneNumber(phoneNumber);

    // Check if there's an existing signup session
    const otpDoc = await otpCollection.doc(formattedPhone).get();
    if (!otpDoc.exists || otpDoc.data().type !== 'signup') {
      return res.status(400).json({ status: 'error', message: 'No active signup session found for this number' });
    }

    // Generate new OTP
    const otp = Math.floor(1000 + Math.random() * 9000).toString();

    // Update OTP and reset attempts
    await otpCollection.doc(formattedPhone).update({
      otp,
      attempts: 0,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    // Send OTP
    await sendOTP(formattedPhone, otp);

    res.json({
      status: 'success',
      message: 'OTP resent successfully',
      data: {
        phoneNumber: formattedPhone,
        expiresIn: '10 minutes',
        otp: process.env.NODE_ENV !== 'production' ? otp : undefined
      }
    });

  } catch (error) {
    console.error('OTP resend failed:', error);
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

// 🔹 POST /api/vendors/login/initiate - Initiate vendor login (Optional API for path check)
router.post('/login/initiate', async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    if (!phoneNumber) {
      return res.status(400).json({ status: 'error', message: 'Phone number is required' });
    }

    const formattedPhone = formatPhoneNumber(phoneNumber);

    // Check if vendor exists
    const existingVendorSnapshot = await vendorsCollection.where('phoneNumber', '==', formattedPhone).limit(1).get();
    if (existingVendorSnapshot.empty) {
      return res.status(404).json({ status: 'error', message: 'No account found with this phone number' });
    }

    res.json({
      status: 'success',
      message: 'Vendor exists. Please proceed with Firebase SMS.'
    });

  } catch (error) {
    console.error('Login initiation failed:', error);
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
        message: 'Firebase ID Token is required'
      });
    }

    // 1. Verify the Firebase ID Token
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

    const { uid, phone_number } = decodedToken;

    // 2. Check if vendor exists in Firestore
    const vendorDoc = await vendorsCollection.doc(uid).get();

    if (!vendorDoc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Vendor profile not found. If you are new, please sign up.'
      });
    }

    // 3. Role/Claims Check - Auto-fix if missing
    if (decodedToken.role !== 'vendor') {
      await auth.setCustomUserClaims(uid, { role: 'vendor' });
    }

    const vendorData = vendorDoc.data();

    // 4. Update last login time
    await vendorsCollection.doc(uid).update({
      lastLoginAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    res.json({
      status: 'success',
      message: 'Login successful',
      data: {
        new_user: false,
        vendor: {
          vendorId: uid,
          name: vendorData.name,
          businessName: vendorData.businessName,
          email: vendorData.email,
          phoneNumber: vendorData.phoneNumber,
          phoneVerified: true,
          service: vendorData.service || null,
          is_onboarded: vendorData.is_onboarded || false,
          service_status: vendorData.service_status || false,
          profile_img: vendorData.profile_img || null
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

// 🔹 POST /api/vendors/login/resend-otp - Resend Login OTP
router.post('/login/resend-otp', async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    if (!phoneNumber) {
      return res.status(400).json({ status: 'error', message: 'Phone number is required' });
    }

    const formattedPhone = formatPhoneNumber(phoneNumber);

    // Check if there's an existing login session
    const otpDoc = await otpCollection.doc(formattedPhone).get();
    if (!otpDoc.exists || otpDoc.data().type !== 'login') {
      return res.status(400).json({ status: 'error', message: 'No active login session found for this number' });
    }

    // Generate new OTP
    const otp = Math.floor(1000 + Math.random() * 9000).toString();

    // Update OTP
    await otpCollection.doc(formattedPhone).update({
      otp,
      attempts: 0,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    // Send OTP
    await sendOTP(formattedPhone, otp);

    res.json({
      status: 'success',
      message: 'OTP resent successfully',
      data: {
        phoneNumber: formattedPhone,
        expiresIn: '10 minutes',
        otp: process.env.NODE_ENV !== 'production' ? otp : undefined
      }
    });

  } catch (error) {
    console.error('OTP resend failed:', error);
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

// Get all vendors
router.get('/', verifyToken, async (req, res) => {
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
router.get('/:id', verifyToken, async (req, res) => {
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

    // Set whatsappNumber: use provided value (formatted) or default to phone number
    vendorData.whatsappNumber = (vendorData.whatsappNumber && typeof vendorData.whatsappNumber === 'string')
      ? formatPhoneNumber(vendorData.whatsappNumber)
      : formatPhoneNumber(vendorData.phoneNumber);

    const timestamp = admin.firestore.FieldValue.serverTimestamp();

    // 3️⃣ Save vendor details in Firestore
    const docRef = await vendorsCollection.doc(userRecord.uid).set({
      ...vendorData,
      authUid: userRecord.uid,
      dateOfBirth: vendorData.dateOfBirth || null,
      gender: vendorData.gender || null,
      service: vendorData.service || null,
      is_onboarded: vendorData.is_onboarded || false,
      service_status: payload.service_status || false,
      adminVerified: false,
      Advertise: false,
      advertiseUntil: null,
      profile_img: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    res.status(201).json({
      status: 'success',
      message: 'Vendor registered successfully',
      data: {
        vendorId: userRecord.uid,
        new_user: true,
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
router.put('/:id', verifyToken, async (req, res) => {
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
router.delete('/:id', verifyToken, async (req, res) => {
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
