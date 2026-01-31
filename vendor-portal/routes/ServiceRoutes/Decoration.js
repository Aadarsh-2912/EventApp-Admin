const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const decorationCollection = db.collection('decoration');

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
const formatDecoration = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    decorationId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

// 🔹 Predefined decoration services
const PREDEFINED_SERVICES = [
  'Wedding stage decoration',
  'Mandap setup',
  'Table & Chair Decoration',
  'Entrance Arch',
  'Event hall decoration',
  'Themed Photo Booth'
];

// 🔹 Predefined additional services
const PREDEFINED_ADDITIONAL_SERVICES = [
  'Lighting Included',
  'Flower Arrangement Included',
  'Stage Props Included',
  'Delivery & Setup Service'
];

// 🔹 Validate input payload
const validateDecorationPayload = (payload, { isUpdate = false } = {}) => {
  const errors = [];
  const requiredFields = [
    'businessName',
    'phoneNumber',
    'serviceLocation',
    'services',
    'packageName',
    'priceRange',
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
      // Validate each service is a valid predefined service or custom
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

  // Validate inclusions (optional, but if provided should be an array)
  if (payload.inclusions !== undefined) {
    if (!Array.isArray(payload.inclusions)) {
      errors.push('inclusions must be an array');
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
        if (typeof service !== 'string') {
          errors.push(`additionalServices[${index}] must be a string`);
        }
      });
    }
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

// 🔹 POST /api/decoration (Create Decoration Service)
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

      if (typeof payload.inclusions === 'string') {
        try {
          payload.inclusions = JSON.parse(payload.inclusions);
        } catch {
          payload.inclusions = payload.inclusions ? [payload.inclusions] : [];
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

      const errors = validateDecorationPayload(payload);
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
          'decoration/images'
        );
        imageUrls.push(imageUrl);
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await decorationCollection.add({
        vendorId,
        businessName: payload.businessName,
        phoneNumber: payload.phoneNumber,
        serviceLocation: payload.serviceLocation,
        services: payload.services, // Array of service names
        packageName: payload.packageName,
        priceRange: payload.priceRange,
        inclusions: payload.inclusions || [], // Array of inclusion items
        customizationAvailable: payload.customizationAvailable,
        additionalServices: payload.additionalServices || [], // Array of additional service names
        images: imageUrls,
        description: payload.description || '',
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      res.status(201).json({
        status: 'success',
        message: 'Decoration service created successfully',
        data: formatDecoration(created),
      });
    } catch (error) {
      console.error('Decoration service creation failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 GET /api/decoration (Get all decoration services by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await decorationCollection.where('vendorId', '==', vendorId).get();
    const decorationServices = snapshot.docs.map(formatDecoration).filter(Boolean);

    res.json({
      status: 'success',
      count: decorationServices.length,
      data: decorationServices,
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/decoration/:id (Get single decoration service by ID)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const decorationId = req.params.id;

    const doc = await decorationCollection.doc(decorationId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Decoration service not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This decoration service belongs to another vendor.',
      });
    }

    res.json({
      status: 'success',
      data: formatDecoration(doc),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/decoration/services/predefined (Get predefined service list)
router.get('/services/predefined', (req, res) => {
  res.json({
    status: 'success',
    data: {
      services: PREDEFINED_SERVICES,
      additionalServices: PREDEFINED_ADDITIONAL_SERVICES,
    },
  });
});

// 🔹 PUT /api/decoration/:id (Update Decoration Service)
router.put(
  '/:id',
  verifyToken,
  upload.array('images', 20),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const decorationId = req.params.id;
      const payload = req.body || {};

      const docRef = decorationCollection.doc(decorationId);
      const doc = await docRef.get();

      if (!doc.exists) {
        return res.status(404).json({
          status: 'error',
          message: 'Decoration service not found',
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

      if (typeof payload.inclusions === 'string') {
        try {
          payload.inclusions = JSON.parse(payload.inclusions);
        } catch {
          payload.inclusions = payload.inclusions ? [payload.inclusions] : [];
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

      const errors = validateDecorationPayload(payload, { isUpdate: true });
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
          'decoration/images'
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
        message: 'Decoration service updated successfully',
        data: formatDecoration(updatedDoc),
      });
    } catch (error) {
      console.error('Decoration update failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 DELETE /api/decoration/:id (Delete Decoration Service)
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const decorationId = req.params.id;

    const docRef = decorationCollection.doc(decorationId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Decoration service not found',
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
      message: 'Decoration service deleted successfully',
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

module.exports = router;

