const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const musicEntertainmentCollection = db.collection('musicEntertainment');

// 🔹 Multer for media uploads (store temporarily in memory)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit for video support
});

// 🔹 Format Firestore timestamp
const formatTimestamp = (value) => {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  return value;
};

// 🔹 Format Firestore document
const formatMusicEntertainment = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    musicEntertainmentId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

// 🔹 Predefined music groups
const PREDEFINED_GROUPS = [
  'DJ',
  'Live Band',
  'Orchestra',
  'Solo Artist',
  'Duo',
  'Trio',
  'Quartet',
  'Choir',
  'Dance Group',
  'Comedy Group',
  'Magician',
  'Other'
];

// 🔹 Validate input payload
const validateMusicEntertainmentPayload = (payload, { isUpdate = false } = {}) => {
  const errors = [];
  const requiredFields = [
    'businessName',
    'phoneNumber',
    'serviceLocation',
    'group',
    'yearsOfExperience',
    'crewMembers',
    'serviceDuration',
    'price',
    'extraChargesPerHour',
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

  // Validate group is a string
  if (payload.group !== undefined && typeof payload.group !== 'string') {
    errors.push('group must be a string');
  }

  // Validate yearsOfExperience is a number
  if (payload.yearsOfExperience !== undefined && isNaN(Number(payload.yearsOfExperience))) {
    errors.push('yearsOfExperience must be a number');
  }
  if (payload.yearsOfExperience !== undefined && Number(payload.yearsOfExperience) < 0) {
    errors.push('yearsOfExperience must be a positive number');
  }

  // Validate crewMembers is a number
  if (payload.crewMembers !== undefined && isNaN(Number(payload.crewMembers))) {
    errors.push('crewMembers must be a number');
  }
  if (payload.crewMembers !== undefined && Number(payload.crewMembers) < 0) {
    errors.push('crewMembers must be a positive number');
  }

  // Validate availableEquipment (optional, but if provided should be a string)
  if (payload.availableEquipment !== undefined && typeof payload.availableEquipment !== 'string') {
    errors.push('availableEquipment must be a string');
  }

  // Validate serviceDuration is a number
  if (payload.serviceDuration !== undefined && isNaN(Number(payload.serviceDuration))) {
    errors.push('serviceDuration must be a number');
  }
  if (payload.serviceDuration !== undefined && Number(payload.serviceDuration) < 0) {
    errors.push('serviceDuration must be a positive number');
  }

  // Validate price is a number
  if (payload.price !== undefined && isNaN(Number(payload.price))) {
    errors.push('price must be a number');
  }
  if (payload.price !== undefined && Number(payload.price) < 0) {
    errors.push('price must be a positive number');
  }

  // Validate extraChargesPerHour is a number
  if (payload.extraChargesPerHour !== undefined && isNaN(Number(payload.extraChargesPerHour))) {
    errors.push('extraChargesPerHour must be a number');
  }
  if (payload.extraChargesPerHour !== undefined && Number(payload.extraChargesPerHour) < 0) {
    errors.push('extraChargesPerHour must be a positive number');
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
      // tagService is not required for Music & Entertainment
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

router.post(
  '/',
  verifyToken,
  upload.array('media', 20), // Allow up to 20 files
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Parse mediaMetadata if it's a string
      if (typeof payload.mediaMetadata === 'string') {
        try {
          payload.mediaMetadata = JSON.parse(payload.mediaMetadata);
        } catch {
          payload.mediaMetadata = [];
        }
      }

      // Convert numeric fields
      if (payload.yearsOfExperience !== undefined) {
        payload.yearsOfExperience = Number(payload.yearsOfExperience);
      }
      if (payload.crewMembers !== undefined) {
        payload.crewMembers = Number(payload.crewMembers);
      }
      if (payload.serviceDuration !== undefined) {
        payload.serviceDuration = Number(payload.serviceDuration);
      }
      if (payload.price !== undefined) {
        payload.price = Number(payload.price);
      }
      if (payload.extraChargesPerHour !== undefined) {
        payload.extraChargesPerHour = Number(payload.extraChargesPerHour);
      }

      // Convert termsAccepted to boolean
      payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      const errors = validateMusicEntertainmentPayload(payload);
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
        const folder = fileType === 'video' ? 'musicEntertainment/videos' : 'musicEntertainment/images';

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
          description: metadata.description || '',
          filename: file.originalname,
          mimetype: file.mimetype,
        });
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await musicEntertainmentCollection.add({
        vendorId,
        businessName: payload.businessName,
        phoneNumber: payload.phoneNumber,
        serviceLocation: payload.serviceLocation,
        group: payload.group,
        yearsOfExperience: payload.yearsOfExperience,
        crewMembers: payload.crewMembers,
        availableEquipment: payload.availableEquipment || '',
        serviceDuration: payload.serviceDuration,
        price: payload.price,
        extraChargesPerHour: payload.extraChargesPerHour,
        media: mediaItems,
        description: payload.description || '',
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      // Update vendor profile with service and onboarding status
      await db.collection('vendors').doc(vendorId).update({
        service: 'MusicEntertainment',
        is_onboarded: true
      });

      res.status(201).json({
        status: 'success',
        message: 'Music & Entertainment service created successfully',
        data: formatMusicEntertainment(created),
      });
    } catch (error) {
      console.error('Music & Entertainment service creation failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 GET /api/music-entertainment (Get all music & entertainment services by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await musicEntertainmentCollection.where('vendorId', '==', vendorId).get();
    const musicEntertainmentServices = snapshot.docs.map(formatMusicEntertainment).filter(Boolean);

    res.json({
      status: 'success',
      count: musicEntertainmentServices.length,
      data: musicEntertainmentServices,
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/music-entertainment/:id (Get single music & entertainment service by ID)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const musicEntertainmentId = req.params.id;

    const doc = await musicEntertainmentCollection.doc(musicEntertainmentId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Music & Entertainment service not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This music & entertainment service belongs to another vendor.',
      });
    }

    res.json({
      status: 'success',
      data: formatMusicEntertainment(doc),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/music-entertainment/groups/predefined (Get predefined groups list)
router.get('/groups/predefined', (req, res) => {
  res.json({
    status: 'success',
    data: PREDEFINED_GROUPS,
  });
});

// 🔹 PUT /api/music-entertainment/:id (Update Music & Entertainment Service)
router.put(
  '/:id',
  verifyToken,
  upload.array('media', 20),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const musicId = req.params.id;
      const payload = req.body || {};

      const docRef = musicEntertainmentCollection.doc(musicId);
      const doc = await docRef.get();

      if (!doc.exists) {
        return res.status(404).json({
          status: 'error',
          message: 'Music & Entertainment service not found',
        });
      }

      const existingData = doc.data();
      if (existingData.vendorId !== vendorId) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied',
        });
      }

      // Convert numeric fields
      if (payload.yearsOfExperience !== undefined) payload.yearsOfExperience = Number(payload.yearsOfExperience);
      if (payload.crewMembers !== undefined) payload.crewMembers = Number(payload.crewMembers);
      if (payload.serviceDuration !== undefined) payload.serviceDuration = Number(payload.serviceDuration);
      if (payload.price !== undefined) payload.price = Number(payload.price);
      if (payload.extraChargesPerHour !== undefined) payload.extraChargesPerHour = Number(payload.extraChargesPerHour);

      // Convert termsAccepted to boolean
      if (payload.termsAccepted !== undefined) payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      const errors = validateMusicEntertainmentPayload(payload, { isUpdate: true });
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
        const folder = fileType === 'video' ? 'musicEntertainment/videos' : 'musicEntertainment/images';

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
        message: 'Music & Entertainment service updated successfully',
        data: formatMusicEntertainment(updatedDoc),
      });
    } catch (error) {
      console.error('Music & Entertainment update failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 DELETE /api/music-entertainment/:id (Delete Music & Entertainment Service)
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const musicId = req.params.id;

    const docRef = musicEntertainmentCollection.doc(musicId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Music & Entertainment service not found',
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
      message: 'Music & Entertainment service deleted successfully',
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

module.exports = router;

