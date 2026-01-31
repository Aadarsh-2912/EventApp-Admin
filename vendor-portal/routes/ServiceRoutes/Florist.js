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
// Allow multiple files - images and videos
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit for videos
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

  // Validate services array
  if (payload.services !== undefined) {
    if (!Array.isArray(payload.services)) {
      errors.push('services must be an array');
    } else if (payload.services.length === 0) {
      errors.push('At least one service is required');
    } else {
      // Validate each service
      payload.services.forEach((service, index) => {
        if (!service.serviceName || typeof service.serviceName !== 'string') {
          errors.push(`services[${index}].serviceName is required and must be a string`);
        }
        if (service.price === undefined || isNaN(Number(service.price))) {
          errors.push(`services[${index}].price is required and must be a number`);
        }
        if (Number(service.price) < 0) {
          errors.push(`services[${index}].price must be a positive number`);
        }
      });
    }
  }

  // Validate media array (if provided)
  if (payload.media !== undefined && payload.media.length > 0) {
    if (!Array.isArray(payload.media)) {
      errors.push('media must be an array');
    } else {
      // Count videos
      const videoCount = payload.media.filter(m => m.type === 'video').length;
      if (videoCount > 1) {
        errors.push('Only one video is allowed in media');
      }

      // Validate each media item
      payload.media.forEach((mediaItem, index) => {
        if (!mediaItem.tagService || typeof mediaItem.tagService !== 'string') {
          errors.push(`media[${index}].tagService is required and must be a string`);
        }
        if (mediaItem.description !== undefined && typeof mediaItem.description !== 'string') {
          errors.push(`media[${index}].description must be a string`);
        }
        if (mediaItem.type && !['image', 'video'].includes(mediaItem.type)) {
          errors.push(`media[${index}].type must be either 'image' or 'video'`);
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
  return 'image'; // default
}

// 🔹 POST /api/florist (Create Florist Service)
router.post(
  '/',
  verifyToken,
  upload.array('media', 20), // Allow up to 20 files (images + 1 video)
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Parse services array if it's a string
      if (typeof payload.services === 'string') {
        try {
          payload.services = JSON.parse(payload.services);
        } catch {
          return res.status(400).json({
            status: 'error',
            message: 'Invalid services JSON format',
          });
        }
      }

      // Parse media array if it's a string (for metadata)
      if (typeof payload.mediaMetadata === 'string') {
        try {
          payload.mediaMetadata = JSON.parse(payload.mediaMetadata);
        } catch {
          payload.mediaMetadata = [];
        }
      }

      // Convert termsAccepted to boolean
      payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      const errors = validateFloristPayload(payload);
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Process uploaded files
      const mediaFiles = req.files || [];
      const mediaItems = [];

      // Check video count
      const videoFiles = mediaFiles.filter(f => getFileType(f.mimetype) === 'video');
      if (videoFiles.length > 1) {
        return res.status(400).json({
          status: 'error',
          message: 'Only one video is allowed in media uploads',
        });
      }

      // Upload each file and create media item
      for (let i = 0; i < mediaFiles.length; i++) {
        const file = mediaFiles[i];
        const fileType = getFileType(file.mimetype);
        const folder = fileType === 'video' ? 'florist/videos' : 'florist/images';

        const mediaUrl = await uploadMediaToFirebase(
          file.buffer,
          file.originalname,
          folder,
          file.mimetype
        );

        // Get metadata for this file (if provided)
        const metadata = Array.isArray(payload.mediaMetadata) && payload.mediaMetadata[i]
          ? payload.mediaMetadata[i]
          : {};

        mediaItems.push({
          url: mediaUrl,
          type: fileType,
          tagService: metadata.tagService || payload.services[0]?.serviceName || 'General',
          description: metadata.description || '',
          filename: file.originalname,
          mimetype: file.mimetype,
        });
      }

      // If media metadata is provided separately (for existing media or manual entry)
      if (Array.isArray(payload.media) && payload.media.length > 0) {
        // Merge uploaded files with provided metadata
        payload.media.forEach((mediaItem, index) => {
          if (index < mediaItems.length) {
            // Update with provided metadata
            if (mediaItem.tagService) mediaItems[index].tagService = mediaItem.tagService;
            if (mediaItem.description !== undefined) mediaItems[index].description = mediaItem.description;
          } else {
            // Media item without file (existing URL or external)
            mediaItems.push({
              url: mediaItem.url || '',
              type: mediaItem.type || 'image',
              tagService: mediaItem.tagService || 'General',
              description: mediaItem.description || '',
            });
          }
        });
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await floristCollection.add({
        vendorId,
        businessName: payload.businessName,
        phoneNumber: payload.phoneNumber,
        serviceLocation: payload.serviceLocation,
        services: payload.services.map(s => ({
          serviceName: s.serviceName,
          price: Number(s.price),
        })),
        media: mediaItems,
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      res.status(201).json({
        status: 'success',
        message: 'Florist service created successfully',
        data: formatFlorist(created),
      });
    } catch (error) {
      console.error('Florist service creation failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 GET /api/florist (Get all florist services by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await floristCollection.where('vendorId', '==', vendorId).get();
    const floristServices = snapshot.docs.map(formatFlorist).filter(Boolean);

    res.json({
      status: 'success',
      count: floristServices.length,
      data: floristServices,
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/florist/:id (Get single florist service by ID)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const floristId = req.params.id;

    const doc = await floristCollection.doc(floristId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Florist service not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This florist service belongs to another vendor.',
      });
    }

    res.json({
      status: 'success',
      data: formatFlorist(doc),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/florist/services/predefined (Get predefined service list)
router.get('/services/predefined', (req, res) => {
  res.json({
    status: 'success',
    data: PREDEFINED_SERVICES,
  });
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

      if (!doc.exists) {
        return res.status(404).json({
          status: 'error',
          message: 'Florist service not found',
        });
      }

      const existingData = doc.data();
      if (existingData.vendorId !== vendorId) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied',
        });
      }

      // Parse services array
      if (typeof payload.services === 'string') {
        try {
          payload.services = JSON.parse(payload.services);
        } catch {
          return res.status(400).json({
            status: 'error',
            message: 'Invalid services JSON format',
          });
        }
      }

      // Parse mediaMetadata
      if (typeof payload.mediaMetadata === 'string') {
        try {
          payload.mediaMetadata = JSON.parse(payload.mediaMetadata);
        } catch {
          payload.mediaMetadata = [];
        }
      }

      if (payload.termsAccepted !== undefined) payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      const errors = validateFloristPayload(payload, { isUpdate: true });
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Handle Media
      // Base: Use payload.media if provided (to allow deletion), else keep existing
      let mediaItems = [];
      if (payload.media !== undefined) {
        if (typeof payload.media === 'string') {
          try { payload.media = JSON.parse(payload.media); } catch { }
        }
        if (Array.isArray(payload.media)) {
          mediaItems = payload.media; // Client sends full list of existing items to keep
        }
      } else {
        mediaItems = existingData.media || [];
      }

      // Check existing video count
      const existingVideos = mediaItems.filter(m => m.type === 'video').length;

      // Process new uploaded files
      const mediaFiles = req.files || [];
      const newVideoFiles = mediaFiles.filter(f => getFileType(f.mimetype) === 'video');

      if (existingVideos + newVideoFiles.length > 1) {
        return res.status(400).json({
          status: 'error',
          message: 'Only one video is allowed. Please delete existing video before uploading a new one.',
        });
      }

      // Upload new files
      for (let i = 0; i < mediaFiles.length; i++) {
        const file = mediaFiles[i];
        const fileType = getFileType(file.mimetype);
        const folder = fileType === 'video' ? 'florist/videos' : 'florist/images';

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
          tagService: metadata.tagService || (payload.services && payload.services[0]?.serviceName) || 'General',
          description: metadata.description || '',
          filename: file.originalname,
          mimetype: file.mimetype,
        });
      }

      // Format services prices
      if (Array.isArray(payload.services)) {
        payload.services = payload.services.map(s => ({
          serviceName: s.serviceName,
          price: Number(s.price),
        }));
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
        message: 'Florist service updated successfully',
        data: formatFlorist(updatedDoc),
      });
    } catch (error) {
      console.error('Florist update failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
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

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Florist service not found',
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
      message: 'Florist service deleted successfully',
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

module.exports = router;

