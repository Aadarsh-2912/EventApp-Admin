const express = require('express');
const router = express.Router();
const { getFirestore, getAdmin } = require('../config/firebase');

const db = getFirestore();
const admin = getAdmin();
const auth = admin.auth();
const usersCollection = db.collection('users');

const formatTimestamp = (value) => {
  if (!value) return null;
  if (typeof value.toDate === 'function') {
    return value.toDate().toISOString();
  }
  return value;
};

const formatUser = (doc) => {
  if (!doc.exists) {
    return null;
  }

  const data = doc.data();
  const { password, ...rest } = data;

  return {
    userId: doc.id,
    ...rest,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt)
  };
};

const validateUserPayload = (payload, { isUpdate = false } = {}) => {
  const errors = [];

  const requiredFields = ['name', 'email', 'dateOfBirth', 'phoneNumber'];
  if (!isUpdate) {
    requiredFields.push('password');
  }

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

  if (payload.dateOfBirth) {
    const date = new Date(payload.dateOfBirth);
    if (Number.isNaN(date.getTime())) {
      errors.push('dateOfBirth must be a valid date');
    } else if (date > new Date()) {
      errors.push('Date of birth cannot be in the future');
    }
  }

  if (payload.password && payload.password.length < 6) {
    errors.push('Password must be at least 6 characters long');
  }

  return errors;
};

const findUserByEmail = async (email) => {
  const snapshot = await usersCollection.where('email', '==', email).limit(1).get();
  return snapshot.empty ? null : snapshot.docs[0];
};

// Get all users
router.get('/', async (req, res) => {
  try {
    const snapshot = await usersCollection.get();
    const users = snapshot.docs
      .map(formatUser)
      .filter(Boolean);

    res.json({
      status: 'success',
      count: users.length,
      data: users
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

// Get single user by ID
router.get('/:id', async (req, res) => {
  try {
    const doc = await usersCollection.doc(req.params.id).get();
    const user = formatUser(doc);

    if (!user) {
      return res.status(404).json({
        status: 'error',
        message: 'User not found'
      });
    }

    res.json({
      status: 'success',
      data: user
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

/// Create new user
router.post('/', async (req, res) => {
  try {
    const payload = req.body || {};
    const errors = validateUserPayload(payload);

    if (errors.length) {
      return res.status(400).json({
        status: 'error',
        message: 'Validation error',
        errors
      });
    }

    const existingUser = await findUserByEmail(payload.email);
    if (existingUser) {
      return res.status(400).json({
        status: 'error',
        message: 'Email already exists'
      });
    }

    // 1️⃣ Create Firebase Auth user
    const userRecord = await auth.createUser({
      email: payload.email,
      password: payload.password,
      displayName: payload.name,
    });

    // 2️⃣ Remove password before Firestore write
    const { password, ...userData } = payload;

    const timestamp = admin.firestore.FieldValue.serverTimestamp();

    // 3️⃣ Save to Firestore using UID as document ID
    await usersCollection.doc(userRecord.uid).set({
      ...userData,
      authUid: userRecord.uid,
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    res.status(201).json({
      status: 'success',
      message: 'User created successfully',
      data: {
        userId: userRecord.uid,
        ...userData,
      }
    });
  } catch (error) {
    console.error('User creation failed:', error);
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});


// Update user
router.put('/:id', async (req, res) => {
  try {
    const docRef = usersCollection.doc(req.params.id);
    const existingDoc = await docRef.get();

    if (!existingDoc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'User not found'
      });
    }

    const payload = req.body || {};
    const errors = validateUserPayload(payload, { isUpdate: true });

    if (errors.length) {
      return res.status(400).json({
        status: 'error',
        message: 'Validation error',
        errors
      });
    }

    if (payload.email) {
      const existingUser = await findUserByEmail(payload.email);
      if (existingUser && existingUser.id !== req.params.id) {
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
      message: 'User updated successfully',
      data: formatUser(updatedDoc)
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

// Delete user
router.delete('/:id', async (req, res) => {
  try {
    const docRef = usersCollection.doc(req.params.id);
    const existingDoc = await docRef.get();

    if (!existingDoc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'User not found'
      });
    }

    await docRef.delete();

    res.json({
      status: 'success',
      message: 'User deleted successfully'
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

module.exports = router;

