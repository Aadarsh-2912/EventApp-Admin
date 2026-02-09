const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const floristCollection = db.collection('florist');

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
const formatFlorist = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    floristId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

// 🔹 Predefined florist services
const PREDEFINED_SERVICES = [
  'Wedding Stage Decoration',
  'Mandap Setup',
  'Table Centerpieces',
  'Car Decoration',
  'Event Hall Decoration',
  'Wedding Garlands'
];

// 🔹 Validate input payload
const validateFloristPayload = (payload, { isUpdate = false } = {}) => {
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

  // Validate services array (Service Type & Amount)
  if (payload.services !== undefined) {
    if (!Array.isArray(payload.services)) {
      errors.push('services must be an array');
    } else if (payload.services.length === 0) {
      errors.push('At least one service is required');
    } else {
      payload.services.forEach((service, index) => {
        if (!service.serviceName || typeof service.serviceName !== 'string') {
          errors.push(`services[${index}].serviceName is required and must be a string`);
        }
        if (service.price === undefined || isNaN(Number(service.price))) {
          errors.push(`services[${index}].price is required and must be a number`);
        }
      });
    }
  }

  // Validate media array (if provided)
  if (payload.media !== undefined && payload.media.length > 0) {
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

// 🔹 POST /api/florist (Create Florist Service)
router.post(
  '/',
  verifyToken,
  upload.array('media', 20),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Parse services array if it's a string
      if (typeof payload.services === 'string') {
        try { payload.services = JSON.parse(payload.services); } catch { }
      }

      // Parse mediaMetadata
      if (typeof payload.mediaMetadata === 'string') {
        try { payload.mediaMetadata = JSON.parse(payload.mediaMetadata); } catch { payload.mediaMetadata = []; }
      }

      // Convert termsAccepted to boolean
      payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      const errors = validateFloristPayload(payload);
      if (errors.length) {
        return res.status(400).json({ status: 'error', message: 'Validation error', errors });
      }

      // Process uploaded files
      const mediaFiles = req.files || [];
      const mediaItems = [];

      // Check video count
      const videoFiles = mediaFiles.filter(f => getFileType(f.mimetype) === 'video');
      if (videoFiles.length > 1) {
        return res.status(400).json({ status: 'error', message: 'Only one video is allowed.' });
      }

      for (let i = 0; i < mediaFiles.length; i++) {
        const file = mediaFiles[i];
        const fileType = getFileType(file.mimetype);
        const url = await uploadMediaToFirebase(file.buffer, file.originalname, 'florist/work', file.mimetype);

        const metadata = Array.isArray(payload.mediaMetadata) && payload.mediaMetadata[i] ? payload.mediaMetadata[i] : {};

        mediaItems.push({
          url,
          type: fileType,
          tagService: metadata.tagService || (payload.services && payload.services[0]?.serviceName) || 'General',
          description: metadata.description || '',
          filename: file.originalname,
          mimetype: file.mimetype,
        });
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await floristCollection.add({
        vendorId,
        businessName: payload.businessName,
        phoneNumber: payload.phoneNumber,
        serviceLocation: payload.serviceLocation,
        services: (payload.services || []).map(s => ({
          serviceName: s.serviceName,
          price: Number(s.price),
        })),
        media: mediaItems,
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      // Update vendor profile with service and onboarding status
      await db.collection('vendors').doc(vendorId).update({
        service: 'Florist',
        is_onboarded: true
      });

      res.status(201).json({ status: 'success', message: 'Florist service created successfully', data: formatFlorist(created) });
    } catch (error) {
      console.error('Florist creation failed:', error);
      res.status(500).json({ status: 'error', message: error.message });
    }
  }
);

// 🔹 GET /api/florist (Get all florist services by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await floristCollection.where('vendorId', '==', vendorId).get();
    const floristServices = snapshot.docs.map(formatFlorist).filter(Boolean);
    res.json({ status: 'success', count: floristServices.length, data: floristServices });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// 🔹 GET /api/florist/:id (Get single florist service by ID)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const floristId = req.params.id;
    const doc = await floristCollection.doc(floristId).get();

    if (!doc.exists) return res.status(404).json({ status: 'error', message: 'Florist service not found' });
    if (doc.data().vendorId !== vendorId) return res.status(403).json({ status: 'error', message: 'Access denied' });

    res.json({ status: 'success', data: formatFlorist(doc) });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// 🔹 GET /api/florist/services/predefined (Get predefined service list)
router.get('/services/predefined', (req, res) => {
  res.json({ status: 'success', data: PREDEFINED_SERVICES });
});

// 🔹 PUT /api/florist/:id (Update Florist Service)
router.put(
  '/:id',
  verifyToken,
  upload.array('media', 20),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const floristId = req.params.id;
      const payload = req.body || {};

      const docRef = floristCollection.doc(floristId);
      const doc = await docRef.get();

      if (!doc.exists) return res.status(404).json({ status: 'error', message: 'Florist service not found' });
      const existingData = doc.data();
      if (existingData.vendorId !== vendorId) return res.status(403).json({ status: 'error', message: 'Access denied' });

      // Parse inputs
      if (typeof payload.services === 'string') {
        try { payload.services = JSON.parse(payload.services); } catch { }
      }
      if (typeof payload.mediaMetadata === 'string') {
        try { payload.mediaMetadata = JSON.parse(payload.mediaMetadata); } catch { payload.mediaMetadata = []; }
      }
      if (payload.termsAccepted !== undefined) payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      const errors = validateFloristPayload(payload, { isUpdate: true });
      if (errors.length) return res.status(400).json({ status: 'error', message: 'Validation error', errors });

      // Handle Media update
      let mediaItems = [];
      if (payload.media !== undefined) {
        if (typeof payload.media === 'string') {
          try { payload.media = JSON.parse(payload.media); } catch { }
        }
        if (Array.isArray(payload.media)) mediaItems = payload.media;
      } else {
        mediaItems = existingData.media || [];
      }

      // Check video count
      const existingVideos = mediaItems.filter(m => m.type === 'video').length;
      const mediaFiles = req.files || [];
      const newVideoFiles = mediaFiles.filter(f => getFileType(f.mimetype) === 'video');

      if (existingVideos + newVideoFiles.length > 1) {
        return res.status(400).json({ status: 'error', message: 'Only one video is allowed.' });
      }

      // Upload new files
      for (let i = 0; i < mediaFiles.length; i++) {
        const file = mediaFiles[i];
        const fileType = getFileType(file.mimetype);
        const url = await uploadMediaToFirebase(file.buffer, file.originalname, 'florist/work', file.mimetype);

        const metadata = Array.isArray(payload.mediaMetadata) && payload.mediaMetadata[i] ? payload.mediaMetadata[i] : {};

        mediaItems.push({
          url,
          type: fileType,
          tagService: metadata.tagService || (payload.services && payload.services[0]?.serviceName) || 'General',
          description: metadata.description || '',
          filename: file.originalname,
          mimetype: file.mimetype,
        });
      }

      const updateData = {
        ...payload,
        services: payload.services ? payload.services.map(s => ({ serviceName: s.serviceName, price: Number(s.price) })) : existingData.services,
        media: mediaItems,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      await docRef.update(updateData);
      const updatedDoc = await docRef.get();
      res.json({ status: 'success', message: 'Florist service updated successfully', data: formatFlorist(updatedDoc) });
    } catch (error) {
      console.error('Florist update failed:', error);
      res.status(500).json({ status: 'error', message: error.message });
    }
  }
);

// 🔹 DELETE /api/florist/:id (Delete Florist Service)
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const floristId = req.params.id;
    const docRef = floristCollection.doc(floristId);
    const doc = await docRef.get();

    if (!doc.exists) return res.status(404).json({ status: 'error', message: 'Florist service not found' });
    if (doc.data().vendorId !== vendorId) return res.status(403).json({ status: 'error', message: 'Access denied' });

    await docRef.delete();
    res.json({ status: 'success', message: 'Florist service deleted successfully' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

module.exports = router;

