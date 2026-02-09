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
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit for video support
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
    'fullName',
    'phoneNumber',
    'packageName',
    'packageType',
    'minGuests',
    'minPrice',
    'maxGuests',
    'maxPrice',
  ];

  requiredFields.forEach((f) => {
    if (!isUpdate && payload[f] === undefined) errors.push(`${f} is required`);
  });

  // Validate packageName is a string
  if (payload.packageName !== undefined && typeof payload.packageName !== 'string') {
    errors.push('packageName must be a string');
  }

  // Validate packageType
  const validPackageTypes = ['Veg', 'Non-Veg', 'Mixed'];
  if (payload.packageType && !validPackageTypes.includes(payload.packageType)) {
    errors.push(`packageType must be one of: ${validPackageTypes.join(', ')}`);
  }

  // Validate guest counts and prices are numbers
  if (payload.minGuests !== undefined && isNaN(Number(payload.minGuests))) {
    errors.push('minGuests must be a number');
  }
  if (payload.minPrice !== undefined && isNaN(Number(payload.minPrice))) {
    errors.push('minPrice must be a number');
  }
  if (payload.maxGuests !== undefined && isNaN(Number(payload.maxGuests))) {
    errors.push('maxGuests must be a number');
  }
  if (payload.maxPrice !== undefined && isNaN(Number(payload.maxPrice))) {
    errors.push('maxPrice must be a number');
  }

  // Validate minGuests < maxGuests
  if (
    payload.minGuests !== undefined &&
    payload.maxGuests !== undefined &&
    Number(payload.minGuests) >= Number(payload.maxGuests)
  ) {
    errors.push('minGuests must be less than maxGuests');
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
        if (!dish.dishType || !['Veg', 'Non-Veg'].includes(dish.dishType)) {
          errors.push(`dishes[${index}].dishType must be 'Veg' or 'Non-Veg'`);
        }
        if (!dish.cuisineType) {
          errors.push(`dishes[${index}].cuisineType is required`);
        }
        if (!dish.dishCategory) {
          errors.push(`dishes[${index}].dishCategory is required`);
        }
      });
    }
  }

  // Validate description (optional)
  if (payload.description !== undefined && typeof payload.description !== 'string') {
    errors.push('description must be a string');
  }

  // Validate media array (optional)
  if (payload.media !== undefined) {
    if (!Array.isArray(payload.media)) {
      errors.push('media must be an array');
    } else {
      const videoCount = payload.media.filter(m => m.type === 'video').length;
      if (videoCount > 1) {
        errors.push('Only one video is allowed in media');
      }
      payload.media.forEach((m, index) => {
        if (!m.tagService || typeof m.tagService !== 'string') {
          errors.push(`media[${index}].tagService is required`);
        }
      });
    }
  }

  return errors;
};

// 🔹 Helper: Upload media to Firebase Storage
async function uploadMediaToFirebase(fileBuffer, filename, folder, contentType) {
  const file = bucket.file(`${folder}/${Date.now()}_${filename}`);
  await file.save(fileBuffer, {
    metadata: { contentType: contentType || 'image/jpeg' },
  });
  await file.makePublic();
  return file.publicUrl();
}

// 🔹 Helper: Determine file type from mimetype
function getFileType(mimetype) {
  if (mimetype.startsWith('video/')) return 'video';
  if (mimetype.startsWith('image/')) return 'image';
  return 'image';
}

// 🔹 POST /api/bawarchi (Create Bawarchi Service)
router.post(
  '/',
  verifyToken,
  upload.array('media', 20),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Parse arrays if they're strings
      if (typeof payload.dishes === 'string') {
        try {
          payload.dishes = JSON.parse(payload.dishes);
        } catch {
          payload.dishes = payload.dishes ? [payload.dishes] : [];
        }
      }

      if (typeof payload.mediaMetadata === 'string') {
        try {
          payload.mediaMetadata = JSON.parse(payload.mediaMetadata);
        } catch {
          payload.mediaMetadata = [];
        }
      }

      // Convert numeric strings to numbers
      if (payload.minGuests !== undefined) payload.minGuests = Number(payload.minGuests);
      if (payload.minPrice !== undefined) payload.minPrice = Number(payload.minPrice);
      if (payload.maxGuests !== undefined) payload.maxGuests = Number(payload.maxGuests);
      if (payload.maxPrice !== undefined) payload.maxPrice = Number(payload.maxPrice);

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

      // Upload media to Firebase Storage
      const mediaFiles = req.files || [];
      const mediaItems = [];

      // Check video count
      const videoFiles = mediaFiles.filter(f => getFileType(f.mimetype) === 'video');
      if (videoFiles.length > 1) {
        return res.status(400).json({ status: 'error', message: 'Only one video is allowed' });
      }

      for (let i = 0; i < mediaFiles.length; i++) {
        const file = mediaFiles[i];
        const fileType = getFileType(file.mimetype);
        const folder = fileType === 'video' ? 'bawarchi/videos' : 'bawarchi/images';

        const mediaUrl = await uploadMediaToFirebase(
          file.buffer,
          file.originalname,
          folder,
          file.mimetype
        );

        const metadata = Array.isArray(payload.mediaMetadata) && payload.mediaMetadata[i]
          ? payload.mediaMetadata[i]
          : {};

        mediaItems.push({
          url: mediaUrl,
          type: fileType,
          tagService: metadata.tagService || 'General',
          description: metadata.description || '',
          filename: file.originalname,
          mimetype: file.mimetype,
        });
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await bawarchiCollection.add({
        vendorId,
        fullName: payload.fullName,
        phoneNumber: payload.phoneNumber,
        packageName: payload.packageName,
        packageType: payload.packageType,
        minGuests: payload.minGuests,
        minPrice: payload.minPrice,
        maxGuests: payload.maxGuests,
        maxPrice: payload.maxPrice,
        dishes: payload.dishes || [],
        media: mediaItems,
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      // Update vendor profile with service and onboarding status
      await db.collection('vendors').doc(vendorId).update({
        service: 'Bawarchi',
        is_onboarded: true
      });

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
  });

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

router.put(
  '/:id',
  verifyToken,
  upload.array('media', 20),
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
      if (typeof payload.dishes === 'string') {
        try {
          payload.dishes = JSON.parse(payload.dishes);
        } catch {
          payload.dishes = payload.dishes ? [payload.dishes] : [];
        }
      }

      // Convert numeric strings to numbers
      if (payload.minGuests !== undefined) payload.minGuests = Number(payload.minGuests);
      if (payload.minPrice !== undefined) payload.minPrice = Number(payload.minPrice);
      if (payload.maxGuests !== undefined) payload.maxGuests = Number(payload.maxGuests);
      if (payload.maxPrice !== undefined) payload.maxPrice = Number(payload.maxPrice);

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

      // Handle media
      let mediaItems = [];
      if (payload.media !== undefined) {
        if (typeof payload.media === 'string') {
          try { payload.media = JSON.parse(payload.media); } catch { }
        }
        if (Array.isArray(payload.media)) {
          mediaItems = payload.media;
        }
      } else {
        mediaItems = existingData.media || [];
      }

      const existingVideos = mediaItems.filter(m => m.type === 'video').length;
      const mediaFiles = req.files || [];
      const newVideoFiles = mediaFiles.filter(f => getFileType(f.mimetype) === 'video');

      if (existingVideos + newVideoFiles.length > 1) {
        return res.status(400).json({ status: 'error', message: 'Only one video is allowed in total' });
      }

      if (typeof payload.mediaMetadata === 'string') {
        try {
          payload.mediaMetadata = JSON.parse(payload.mediaMetadata);
        } catch {
          payload.mediaMetadata = [];
        }
      }

      for (let i = 0; i < mediaFiles.length; i++) {
        const file = mediaFiles[i];
        const fileType = getFileType(file.mimetype);
        const folder = fileType === 'video' ? 'bawarchi/videos' : 'bawarchi/images';

        const mediaUrl = await uploadMediaToFirebase(
          file.buffer,
          file.originalname,
          folder,
          file.mimetype
        );

        const metadata = Array.isArray(payload.mediaMetadata) && payload.mediaMetadata[i]
          ? payload.mediaMetadata[i]
          : {};

        mediaItems.push({
          url: mediaUrl,
          type: fileType,
          tagService: metadata.tagService || 'General',
          description: metadata.description || '',
          filename: file.originalname,
          mimetype: file.mimetype,
        });
      }

      const updateData = {
        ...payload,
        media: mediaItems,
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

