const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const bawarchiCollection = db.collection('bawarchi');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});

const formatTimestamp = (value) => {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  return value;
};

const formatBawarchi = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    bawarchiId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

const PREDEFINED_CUISINES = [
  'North Indian',
  'South Indian',
  'Chinese',
  'Continental',
  'Italian',
  'Mexican',
  'Thai',
  'Mughlai',
  'Rajasthani',
  'Gujarati',
  'Bengali',
  'Punjabi',
  'Hyderabadi',
  'Kerala',
  'Other'
];

// 🔹 Predefined specialties
const PREDEFINED_SPECIALTIES = [
  'Wedding Catering',
  'Party Catering',
  'Home Cooking',
  'Live Cooking',
  'Tandoor Specialties',
  'Desserts',
  'Street Food',
  'Traditional Recipes',
  'Fusion Cuisine',
  'Other'
];

const validateBawarchiPayload = (payload, { isUpdate = false } = {}) => {
  const errors = [];
  const requiredFields = [
    'businessName',
    'phoneNumber',
    'serviceLocation',
    'fullName',
    'yearsOfExperience',
    'cuisineTypes',
    'pricePerPlate',
    'minOrderSize',
    'maxOrderSize',
  ];

  requiredFields.forEach((f) => {
    if (!isUpdate && payload[f] === undefined) errors.push(`${f} is required`);
  });

  // Validate businessName is a string
  if (payload.businessName !== undefined && typeof payload.businessName !== 'string') {
    errors.push('businessName must be a string');
  }

  // Validate phoneNumber is a string
  if (payload.phoneNumber !== undefined && typeof payload.phoneNumber !== 'string') {
    errors.push('phoneNumber must be a string');
  }

  // Validate serviceLocation is a string
  if (payload.serviceLocation !== undefined && typeof payload.serviceLocation !== 'string') {
    errors.push('serviceLocation must be a string');
  }

  // Validate fullName is a string
  if (payload.fullName !== undefined && typeof payload.fullName !== 'string') {
    errors.push('fullName must be a string');
  }

  // Validate yearsOfExperience is a number
  if (payload.yearsOfExperience !== undefined && isNaN(Number(payload.yearsOfExperience))) {
    errors.push('yearsOfExperience must be a number');
  }
  if (payload.yearsOfExperience !== undefined && Number(payload.yearsOfExperience) < 0) {
    errors.push('yearsOfExperience must be a positive number');
  }

  // Validate cuisineTypes array
  if (payload.cuisineTypes !== undefined) {
    if (!Array.isArray(payload.cuisineTypes)) {
      errors.push('cuisineTypes must be an array');
    } else if (payload.cuisineTypes.length === 0) {
      errors.push('At least one cuisine type must be selected');
    } else {
      payload.cuisineTypes.forEach((cuisine, index) => {
        if (typeof cuisine !== 'string') {
          errors.push(`cuisineTypes[${index}] must be a string`);
        }
      });
    }
  }

  // Validate specialties array (optional)
  if (payload.specialties !== undefined) {
    if (!Array.isArray(payload.specialties)) {
      errors.push('specialties must be an array');
    }
  }

  // Validate pricePerPlate is a number
  if (payload.pricePerPlate !== undefined && isNaN(Number(payload.pricePerPlate))) {
    errors.push('pricePerPlate must be a number');
  }
  if (payload.pricePerPlate !== undefined && Number(payload.pricePerPlate) < 0) {
    errors.push('pricePerPlate must be a positive number');
  }

  // Validate order sizes are numbers
  if (payload.minOrderSize !== undefined && isNaN(Number(payload.minOrderSize))) {
    errors.push('minOrderSize must be a number');
  }
  if (payload.maxOrderSize !== undefined && isNaN(Number(payload.maxOrderSize))) {
    errors.push('maxOrderSize must be a number');
  }

  // Validate minOrderSize < maxOrderSize
  if (
    payload.minOrderSize !== undefined &&
    payload.maxOrderSize !== undefined &&
    Number(payload.minOrderSize) >= Number(payload.maxOrderSize)
  ) {
    errors.push('minOrderSize must be less than maxOrderSize');
  }

  // Validate staffIncluded boolean (optional)
  if (payload.staffIncluded !== undefined && typeof payload.staffIncluded !== 'boolean') {
    errors.push('staffIncluded must be boolean');
  }

  // Validate dishes array (optional)
  if (payload.dishes !== undefined) {
    if (!Array.isArray(payload.dishes)) {
      errors.push('dishes must be an array');
    } else {
      payload.dishes.forEach((dish, index) => {
        if (!dish.dishName || typeof dish.dishName !== 'string') {
          errors.push(`dishes[${index}].dishName is required and must be a string`);
        }
        if (dish.price !== undefined && isNaN(Number(dish.price))) {
          errors.push(`dishes[${index}].price must be a number`);
        }
      });
    }
  }

  // Validate description (optional)
  if (payload.description !== undefined && typeof payload.description !== 'string') {
    errors.push('description must be a string');
  }

  return errors;
};

// 🔹 Helper: Upload image to Firebase Storage
async function uploadImageToFirebase(fileBuffer, filename, folder) {
  const file = bucket.file(`${folder}/${Date.now()}_${filename}`);
  await file.save(fileBuffer, {
    metadata: { contentType: 'image/jpeg' },
  });
  await file.makePublic();
  return file.publicUrl();
}

// 🔹 POST /api/bawarchi (Create Bawarchi Service)
router.post(
  '/',
  verifyToken,
  upload.array('images', 20), // Allow up to 20 images
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Parse arrays if they're strings
      if (typeof payload.cuisineTypes === 'string') {
        try {
          payload.cuisineTypes = JSON.parse(payload.cuisineTypes);
        } catch {
          payload.cuisineTypes = [payload.cuisineTypes];
        }
      }

      if (typeof payload.specialties === 'string') {
        try {
          payload.specialties = JSON.parse(payload.specialties);
        } catch {
          payload.specialties = payload.specialties ? [payload.specialties] : [];
        }
      }

      if (typeof payload.dishes === 'string') {
        try {
          payload.dishes = JSON.parse(payload.dishes);
        } catch {
          payload.dishes = payload.dishes ? [payload.dishes] : [];
        }
      }

      // Convert string booleans to actual booleans
      if (payload.staffIncluded !== undefined) {
        payload.staffIncluded = payload.staffIncluded === 'true' || payload.staffIncluded === true;
      }

      // Convert numeric strings to numbers
      if (payload.yearsOfExperience !== undefined) {
        payload.yearsOfExperience = Number(payload.yearsOfExperience);
      }
      if (payload.pricePerPlate !== undefined) {
        payload.pricePerPlate = Number(payload.pricePerPlate);
      }
      if (payload.minOrderSize !== undefined) {
        payload.minOrderSize = Number(payload.minOrderSize);
      }
      if (payload.maxOrderSize !== undefined) {
        payload.maxOrderSize = Number(payload.maxOrderSize);
      }

      // Convert dish prices to numbers
      if (Array.isArray(payload.dishes)) {
        payload.dishes = payload.dishes.map((dish) => ({
          ...dish,
          price: dish.price !== undefined ? Number(dish.price) : undefined,
        }));
      }

      // Convert termsAccepted to boolean
      payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      const errors = validateBawarchiPayload(payload);
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Upload images to Firebase Storage
      const imageFiles = req.files || [];
      const imageUrls = [];

      for (const file of imageFiles) {
        const imageUrl = await uploadImageToFirebase(
          file.buffer,
          file.originalname,
          'bawarchi/images'
        );
        imageUrls.push(imageUrl);
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await bawarchiCollection.add({
        vendorId,
        businessName: payload.businessName,
        phoneNumber: payload.phoneNumber,
        serviceLocation: payload.serviceLocation,
        fullName: payload.fullName,
        yearsOfExperience: payload.yearsOfExperience,
        cuisineTypes: payload.cuisineTypes,
        specialties: payload.specialties || [],
        pricePerPlate: payload.pricePerPlate,
        minOrderSize: payload.minOrderSize,
        maxOrderSize: payload.maxOrderSize,
        staffIncluded: payload.staffIncluded || false,
        dishes: payload.dishes || [],
        images: imageUrls,
        description: payload.description || '',
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      res.status(201).json({
        status: 'success',
        message: 'Bawarchi service created successfully',
        data: formatBawarchi(created),
      });
    } catch (error) {
      console.error('Bawarchi service creation failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 GET /api/bawarchi (Get all bawarchi services by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await bawarchiCollection.where('vendorId', '==', vendorId).get();
    const bawarchiServices = snapshot.docs.map(formatBawarchi).filter(Boolean);

    res.json({
      status: 'success',
      count: bawarchiServices.length,
      data: bawarchiServices,
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/bawarchi/:id (Get single bawarchi service by ID)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const bawarchiId = req.params.id;

    const doc = await bawarchiCollection.doc(bawarchiId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Bawarchi service not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This bawarchi service belongs to another vendor.',
      });
    }

    res.json({
      status: 'success',
      data: formatBawarchi(doc),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/bawarchi/options/predefined (Get predefined options)
router.get('/options/predefined', (req, res) => {
  res.json({
    status: 'success',
    data: {
      cuisines: PREDEFINED_CUISINES,
      specialties: PREDEFINED_SPECIALTIES,
    },
  });
});

// 🔹 PUT /api/bawarchi/:id (Update Bawarchi Service)
router.put(
  '/:id',
  verifyToken,
  upload.array('images', 20),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const bawarchiId = req.params.id;
      const payload = req.body || {};

      const docRef = bawarchiCollection.doc(bawarchiId);
      const doc = await docRef.get();

      if (!doc.exists) {
        return res.status(404).json({
          status: 'error',
          message: 'Bawarchi service not found',
        });
      }

      const existingData = doc.data();
      if (existingData.vendorId !== vendorId) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied',
        });
      }

      // Parse arrays if they're strings
      if (typeof payload.cuisineTypes === 'string') {
        try {
          payload.cuisineTypes = JSON.parse(payload.cuisineTypes);
        } catch {
          payload.cuisineTypes = [payload.cuisineTypes];
        }
      }

      if (typeof payload.specialties === 'string') {
        try {
          payload.specialties = JSON.parse(payload.specialties);
        } catch {
          payload.specialties = payload.specialties ? [payload.specialties] : [];
        }
      }

      if (typeof payload.dishes === 'string') {
        try {
          payload.dishes = JSON.parse(payload.dishes);
        } catch {
          payload.dishes = payload.dishes ? [payload.dishes] : [];
        }
      }

      // Convert string booleans to actual booleans
      if (payload.staffIncluded !== undefined) {
        payload.staffIncluded = payload.staffIncluded === 'true' || payload.staffIncluded === true;
      }

      // Convert numeric strings to numbers
      if (payload.yearsOfExperience !== undefined) payload.yearsOfExperience = Number(payload.yearsOfExperience);
      if (payload.pricePerPlate !== undefined) payload.pricePerPlate = Number(payload.pricePerPlate);
      if (payload.minOrderSize !== undefined) payload.minOrderSize = Number(payload.minOrderSize);
      if (payload.maxOrderSize !== undefined) payload.maxOrderSize = Number(payload.maxOrderSize);

      // Convert dish prices to numbers
      if (Array.isArray(payload.dishes)) {
        payload.dishes = payload.dishes.map((dish) => ({
          ...dish,
          price: dish.price !== undefined ? Number(dish.price) : undefined,
        }));
      }

      // Convert termsAccepted to boolean
      if (payload.termsAccepted !== undefined) payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      const errors = validateBawarchiPayload(payload, { isUpdate: true });
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Handle images
      let imageUrls = existingData.images || [];
      if (payload.images !== undefined) {
        if (typeof payload.images === 'string') {
          try { payload.images = JSON.parse(payload.images); } catch { }
        }
        if (Array.isArray(payload.images)) {
          imageUrls = payload.images;
        }
      }

      const imageFiles = req.files || [];
      for (const file of imageFiles) {
        const imageUrl = await uploadImageToFirebase(
          file.buffer,
          file.originalname,
          'bawarchi/images'
        );
        imageUrls.push(imageUrl);
      }

      const updateData = {
        ...payload,
        images: imageUrls,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      await docRef.update(updateData);
      const updatedDoc = await docRef.get();

      res.json({
        status: 'success',
        message: 'Bawarchi service updated successfully',
        data: formatBawarchi(updatedDoc),
      });
    } catch (error) {
      console.error('Bawarchi update failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 DELETE /api/bawarchi/:id (Delete Bawarchi Service)
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const bawarchiId = req.params.id;

    const docRef = bawarchiCollection.doc(bawarchiId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Bawarchi service not found',
      });
    }

    if (doc.data().vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied',
      });
    }

    await docRef.delete();

    res.json({
      status: 'success',
      message: 'Bawarchi service deleted successfully',
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

module.exports = router;

