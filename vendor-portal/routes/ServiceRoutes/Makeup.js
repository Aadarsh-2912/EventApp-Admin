const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const makeupCollection = db.collection('makeup');

// 🔹 Multer for media uploads (store temporarily in memory)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit
});

// 🔹 Format Firestore timestamp
const formatTimestamp = (value) => {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  return value;
};

// 🔹 Format Firestore document
const formatMakeup = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    makeupId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

// 🔹 Predefined makeup services
const PREDEFINED_SERVICES = [
  'Bridal Makeup',
  'Engagement/Reception Makeup',
  'Party Makeup',
  'Pre-Wedding Shoot Makeup',
  'Groom Makeup',
  'Mehendi'
];

// 🔹 Predefined additional services
const PREDEFINED_ADDITIONAL_SERVICES = [
  'Hair Styling',
  'Saree/Dress Draping',
  'Mehendi',
  'Skincare/Pre-Event Treatments'
];

// 🔹 Validate input payload
const validateMakeupPayload = (payload, { isUpdate = false } = {}) => {
  const errors = [];
  const requiredFields = [
    'businessName',
    'phoneNumber',
    'serviceLocation',
    'services',
    'packageName',
    'priceRange',
    'duration',
    'customizationAvailable',
  ];

  requiredFields.forEach((f) => {
    if (!isUpdate && payload[f] === undefined) errors.push(`${f} is required`);
  });

  // Validate services array
  if (payload.services !== undefined) {
    if (!Array.isArray(payload.services)) {
      errors.push('services must be an array');
    } else if (payload.services.length === 0) {
      errors.push('At least one service is required');
    } else {
      // Validate each service is a string
      payload.services.forEach((service, index) => {
        if (typeof service !== 'string') {
          errors.push(`services[${index}] must be a string`);
        }
      });
    }
  }

  // Validate packageName is a string
  if (payload.packageName !== undefined && typeof payload.packageName !== 'string') {
    errors.push('packageName must be a string');
  }

  // Validate priceRange is a string
  if (payload.priceRange !== undefined && typeof payload.priceRange !== 'string') {
    errors.push('priceRange must be a string');
  }

  // Validate duration is a string
  if (payload.duration !== undefined && typeof payload.duration !== 'string') {
    errors.push('duration must be a string');
  }

  // Validate include (optional, but if provided should be an array)
  if (payload.include !== undefined) {
    if (!Array.isArray(payload.include)) {
      errors.push('include must be an array');
    }
  }

  // Validate customizationAvailable boolean
  if (payload.customizationAvailable !== undefined && typeof payload.customizationAvailable !== 'boolean') {
    errors.push('customizationAvailable must be boolean');
  }

  // Validate additionalServices array (optional)
  if (payload.additionalServices !== undefined) {
    if (!Array.isArray(payload.additionalServices)) {
      errors.push('additionalServices must be an array');
    } else {
      // Validate each additional service
      payload.additionalServices.forEach((service, index) => {
        if (!service.serviceName || typeof service.serviceName !== 'string') {
          errors.push(`additionalServices[${index}].serviceName is required and must be a string`);
        }
        if (service.price === undefined || isNaN(Number(service.price))) {
          errors.push(`additionalServices[${index}].price is required and must be a number`);
        }
        if (Number(service.price) < 0) {
          errors.push(`additionalServices[${index}].price must be a positive number`);
        }
      });
    }
  }

  // Validate thingsToKnow (optional, but if provided should be a string)
  if (payload.thingsToKnow !== undefined && typeof payload.thingsToKnow !== 'string') {
    errors.push('thingsToKnow must be a string');
  }

  // Validate media array (optional)
  if (payload.media !== undefined) {
    if (!Array.isArray(payload.media)) {
      errors.push('media must be an array');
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

// 🔹 POST /api/makeup (Create Makeup Service)
router.post(
  '/',
  verifyToken,
  upload.any(),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Parse arrays if they're strings
      if (typeof payload.services === 'string') {
        try {
          payload.services = JSON.parse(payload.services);
        } catch {
          payload.services = [payload.services];
        }
      }

      if (typeof payload.include === 'string') {
        try {
          payload.include = JSON.parse(payload.include);
        } catch {
          payload.include = payload.include ? [payload.include] : [];
        }
      }

      if (typeof payload.additionalServices === 'string') {
        try {
          payload.additionalServices = JSON.parse(payload.additionalServices);
        } catch {
          payload.additionalServices = payload.additionalServices ? [payload.additionalServices] : [];
        }
      }

      // Parse mediaMetadata if it's a string
      if (typeof payload.mediaMetadata === 'string') {
        try {
          payload.mediaMetadata = JSON.parse(payload.mediaMetadata);
        } catch {
          payload.mediaMetadata = [];
        }
      }

      // Convert customizationAvailable to boolean
      payload.customizationAvailable = payload.customizationAvailable === 'true' || payload.customizationAvailable === true;

      // Convert termsAccepted to boolean
      payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      // Convert additionalServices prices to numbers
      if (Array.isArray(payload.additionalServices)) {
        payload.additionalServices = payload.additionalServices.map(service => ({
          serviceName: service.serviceName,
          price: Number(service.price),
        }));
      }

      const errors = validateMakeupPayload(payload);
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

      for (let i = 0; i < mediaFiles.length; i++) {
        const file = mediaFiles[i];
        const fileType = getFileType(file.mimetype);
        const mediaUrl = await uploadMediaToFirebase(
          file.buffer,
          file.originalname,
          'makeup/work',
          file.mimetype
        );

        const metadata = Array.isArray(payload.mediaMetadata) && payload.mediaMetadata[i]
          ? payload.mediaMetadata[i]
          : {};

        mediaItems.push({
          url: mediaUrl,
          type: fileType,
          tagService: 'Work Sample',
          description: metadata.description || payload.description || '',
          filename: file.originalname,
          mimetype: file.mimetype,
        });
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await makeupCollection.add({
        vendorId,
        businessName: payload.businessName,
        phoneNumber: payload.phoneNumber,
        serviceLocation: payload.serviceLocation,
        services: payload.services, // Array of service names
        packageName: payload.packageName,
        priceRange: payload.priceRange,
        duration: payload.duration,
        include: payload.include || [], // Array of inclusion items
        customizationAvailable: payload.customizationAvailable,
        additionalServices: payload.additionalServices || [], // Array of {serviceName, price}
        thingsToKnow: payload.thingsToKnow || '',
        media: mediaItems,
        description: payload.description || '',
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      // Update vendor profile with service and onboarding status
      await db.collection('vendors').doc(vendorId).update({
        service: 'Makeup',
        is_onboarded: true
      });

      res.status(201).json({
        status: 'success',
        message: 'Makeup service created successfully',
        data: formatMakeup(created),
      });
    } catch (error) {
      console.error('Makeup service creation failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 GET /api/makeup (Get all makeup services by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await makeupCollection.where('vendorId', '==', vendorId).get();
    const makeupServices = snapshot.docs.map(formatMakeup).filter(Boolean);

    res.json({
      status: 'success',
      count: makeupServices.length,
      data: makeupServices,
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/makeup/:id (Get single makeup service by ID)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const makeupId = req.params.id;

    const doc = await makeupCollection.doc(makeupId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Makeup service not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This makeup service belongs to another vendor.',
      });
    }

    res.json({
      status: 'success',
      data: formatMakeup(doc),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/makeup/services/predefined (Get predefined service list)
router.get('/services/predefined', (req, res) => {
  res.json({
    status: 'success',
    data: {
      services: PREDEFINED_SERVICES,
      additionalServices: PREDEFINED_ADDITIONAL_SERVICES,
    },
  });
});

// 🔹 PUT /api/makeup/:id (Update Makeup Service)
router.put(
  '/:id',
  verifyToken,
  upload.any(),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const makeupId = req.params.id;
      const payload = req.body || {};

      const docRef = makeupCollection.doc(makeupId);
      const doc = await docRef.get();

      if (!doc.exists) {
        return res.status(404).json({
          status: 'error',
          message: 'Makeup service not found',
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
      if (typeof payload.services === 'string') {
        try {
          payload.services = JSON.parse(payload.services);
        } catch {
          payload.services = [payload.services];
        }
      }

      if (typeof payload.include === 'string') {
        try {
          payload.include = JSON.parse(payload.include);
        } catch {
          payload.include = payload.include ? [payload.include] : [];
        }
      }

      if (typeof payload.additionalServices === 'string') {
        try {
          payload.additionalServices = JSON.parse(payload.additionalServices);
        } catch {
          payload.additionalServices = payload.additionalServices ? [payload.additionalServices] : [];
        }
      }

      // Convert booleans
      if (payload.customizationAvailable !== undefined) payload.customizationAvailable = payload.customizationAvailable === 'true' || payload.customizationAvailable === true;
      if (payload.termsAccepted !== undefined) payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      // Convert additionalServices prices to numbers
      if (Array.isArray(payload.additionalServices)) {
        payload.additionalServices = payload.additionalServices.map(service => ({
          serviceName: service.serviceName,
          price: Number(service.price),
        }));
      }

      const errors = validateMakeupPayload(payload, { isUpdate: true });
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Parse mediaMetadata
      if (typeof payload.mediaMetadata === 'string') {
        try {
          payload.mediaMetadata = JSON.parse(payload.mediaMetadata);
        } catch {
          payload.mediaMetadata = [];
        }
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

      // Upload new files
      const mediaFiles = req.files || [];
      for (let i = 0; i < mediaFiles.length; i++) {
        const file = mediaFiles[i];
        const fileType = getFileType(file.mimetype);
        const mediaUrl = await uploadMediaToFirebase(
          file.buffer,
          file.originalname,
          'makeup/work',
          file.mimetype
        );

        const metadata = Array.isArray(payload.mediaMetadata) && payload.mediaMetadata[i]
          ? payload.mediaMetadata[i]
          : {};

        mediaItems.push({
          url: mediaUrl,
          type: fileType,
          tagService: 'Work Sample',
          description: metadata.description || payload.description || '',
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
        message: 'Makeup service updated successfully',
        data: formatMakeup(updatedDoc),
      });
    } catch (error) {
      console.error('Makeup update failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 DELETE /api/makeup/:id (Delete Makeup Service)
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const makeupId = req.params.id;

    const docRef = makeupCollection.doc(makeupId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Makeup service not found',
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
      message: 'Makeup service deleted successfully',
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

module.exports = router;

