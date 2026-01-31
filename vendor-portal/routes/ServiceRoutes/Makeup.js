const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const makeupCollection = db.collection('makeup');

// 🔹 Multer for image uploads (store temporarily in memory)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit for images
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

  // Validate description (optional, but if provided should be a string)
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

// 🔹 POST /api/makeup (Create Makeup Service)
router.post(
  '/',
  verifyToken,
  upload.array('images', 20), // Allow up to 20 images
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

      // Upload images to Firebase Storage
      const imageFiles = req.files || [];
      const imageUrls = [];

      for (const file of imageFiles) {
        const imageUrl = await uploadImageToFirebase(
          file.buffer,
          file.originalname,
          'makeup/images'
        );
        imageUrls.push(imageUrl);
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
        images: imageUrls,
        description: payload.description || '',
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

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
  upload.array('images', 20),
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

      // Handle images: client can send 'images' as JSON (urls) to keep/replace, 
      // AND/OR upload new files.
      let imageUrls = existingData.images || [];

      // If client provided a list of images to keep (URL strings)
      if (payload.images !== undefined) {
        if (typeof payload.images === 'string') {
          try { payload.images = JSON.parse(payload.images); } catch { }
        }
        if (Array.isArray(payload.images)) {
          imageUrls = payload.images;
        }
      }

      // Upload new files and append
      const imageFiles = req.files || [];
      for (const file of imageFiles) {
        const imageUrl = await uploadImageToFirebase(
          file.buffer,
          file.originalname,
          'makeup/images'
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

