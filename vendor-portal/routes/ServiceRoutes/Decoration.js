const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const decorationCollection = db.collection('decoration');

// 🔹 Multer for media uploads (store temporarily in memory)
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
  ];

  requiredFields.forEach((f) => {
    if (!isUpdate && payload[f] === undefined) errors.push(`${f} is required`);
  });

  if (!isUpdate && !payload.packageDetails) {
    errors.push('packageDetails is required');
  }

  // Validate services array
  if (payload.services !== undefined) {
    if (!Array.isArray(payload.services)) {
      errors.push('services must be an array');
    } else if (payload.services.length === 0) {
      errors.push('At least one service is required');
    } else {
      payload.services.forEach((service, index) => {
        if (typeof service !== 'string') {
          errors.push(`services[${index}] must be a string`);
        }
      });
    }
  }

  // Validate packageDetails
  if (payload.packageDetails !== undefined) {
    const pkg = payload.packageDetails;
    if (pkg.packageName !== undefined && typeof pkg.packageName !== 'string') {
      errors.push('packageDetails.packageName must be a string');
    }
    if (pkg.priceRange !== undefined && typeof pkg.priceRange !== 'string') {
      errors.push('packageDetails.priceRange must be a string');
    }
    if (pkg.inclusions !== undefined && !Array.isArray(pkg.inclusions)) {
      errors.push('packageDetails.inclusions must be an array');
    }
    if (pkg.customizationAvailable !== undefined && typeof pkg.customizationAvailable !== 'boolean') {
      errors.push('packageDetails.customizationAvailable must be boolean');
    }
  }

  // Validate additionalServices array (optional)
  if (payload.additionalServices !== undefined) {
    if (!Array.isArray(payload.additionalServices)) {
      errors.push('additionalServices must be an array');
    } else {
      payload.additionalServices.forEach((service, index) => {
        if (typeof service !== 'string') {
          errors.push(`additionalServices[${index}] must be a string`);
        }
      });
    }
  }


  return errors;
};

// 🔹 Helper: Upload media to Firebase Storage
async function uploadMediaToFirebase(fileBuffer, filename, folder) {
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
  upload.array('media', 20), // Allow up to 20 images
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Parse arrays and objects if they're strings
      if (typeof payload.services === 'string') {
        try { payload.services = JSON.parse(payload.services); } catch { payload.services = [payload.services]; }
      }

      if (typeof payload.packageDetails === 'string') {
        try { payload.packageDetails = JSON.parse(payload.packageDetails); } catch { payload.packageDetails = {}; }
      }

      // Further parse inclusions if it's a string within packageDetails
      if (payload.packageDetails && typeof payload.packageDetails.inclusions === 'string') {
        try { payload.packageDetails.inclusions = JSON.parse(payload.packageDetails.inclusions); } catch { payload.packageDetails.inclusions = [payload.packageDetails.inclusions]; }
      }

      if (typeof payload.additionalServices === 'string') {
        try { payload.additionalServices = JSON.parse(payload.additionalServices); } catch { payload.additionalServices = payload.additionalServices ? [payload.additionalServices] : []; }
      }

      if (typeof payload.mediaMetadata === 'string') {
        try { payload.mediaMetadata = JSON.parse(payload.mediaMetadata); } catch { payload.mediaMetadata = []; }
      }

      // Convert booleans
      if (payload.packageDetails && payload.packageDetails.customizationAvailable !== undefined) {
        payload.packageDetails.customizationAvailable = payload.packageDetails.customizationAvailable === 'true' || payload.packageDetails.customizationAvailable === true;
      }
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
      const mediaFiles = req.files || [];
      const mediaItems = [];

      for (let i = 0; i < mediaFiles.length; i++) {
        const file = mediaFiles[i];
        const url = await uploadMediaToFirebase(
          file.buffer,
          file.originalname,
          'decoration/work'
        );

        const metadata = Array.isArray(payload.mediaMetadata) && payload.mediaMetadata[i]
          ? payload.mediaMetadata[i]
          : {};

        mediaItems.push({
          url,
          type: 'image',
          tagService: metadata.tagService || (payload.services && payload.services[0]) || 'General',
          description: metadata.description || '',
          filename: file.originalname,
          mimetype: file.mimetype
        });
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await decorationCollection.add({
        vendorId,
        businessName: payload.businessName,
        phoneNumber: payload.phoneNumber,
        serviceLocation: payload.serviceLocation,
        services: payload.services || [],
        packageDetails: {
          packageName: payload.packageDetails?.packageName || '',
          priceRange: payload.packageDetails?.priceRange || '',
          inclusions: payload.packageDetails?.inclusions || [],
          customizationAvailable: payload.packageDetails?.customizationAvailable || false,
        },
        additionalServices: payload.additionalServices || [],
        media: mediaItems,
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      // Update vendor profile with service and onboarding status
      await db.collection('vendors').doc(vendorId).update({
        service: 'Decoration',
        is_onboarded: true
      });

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
  upload.array('media', 20),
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

      // Parse arrays and objects if they're strings
      if (typeof payload.services === 'string') {
        try { payload.services = JSON.parse(payload.services); } catch { payload.services = [payload.services]; }
      }

      if (typeof payload.packageDetails === 'string') {
        try { payload.packageDetails = JSON.parse(payload.packageDetails); } catch { payload.packageDetails = {}; }
      }

      if (payload.packageDetails && typeof payload.packageDetails.inclusions === 'string') {
        try { payload.packageDetails.inclusions = JSON.parse(payload.packageDetails.inclusions); } catch { payload.packageDetails.inclusions = [payload.packageDetails.inclusions]; }
      }

      if (typeof payload.additionalServices === 'string') {
        try { payload.additionalServices = JSON.parse(payload.additionalServices); } catch { payload.additionalServices = payload.additionalServices ? [payload.additionalServices] : []; }
      }

      // Convert booleans
      if (payload.packageDetails && payload.packageDetails.customizationAvailable !== undefined) {
        payload.packageDetails.customizationAvailable = payload.packageDetails.customizationAvailable === 'true' || payload.packageDetails.customizationAvailable === true;
      }
      if (payload.termsAccepted !== undefined) payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      if (typeof payload.mediaMetadata === 'string') {
        try { payload.mediaMetadata = JSON.parse(payload.mediaMetadata); } catch { payload.mediaMetadata = []; }
      }

      const errors = validateDecorationPayload(payload, { isUpdate: true });
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Handle media: keep existing if provided in payload.media, and append new files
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

      // Upload new files and append
      const mediaFiles = req.files || [];
      for (let i = 0; i < mediaFiles.length; i++) {
        const file = mediaFiles[i];
        const url = await uploadMediaToFirebase(
          file.buffer,
          file.originalname,
          'decoration/work'
        );

        const metadata = Array.isArray(payload.mediaMetadata) && payload.mediaMetadata[i]
          ? payload.mediaMetadata[i]
          : {};

        mediaItems.push({
          url,
          type: 'image',
          tagService: metadata.tagService || (payload.services && payload.services[0]) || 'General',
          description: metadata.description || '',
          filename: file.originalname,
          mimetype: file.mimetype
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

