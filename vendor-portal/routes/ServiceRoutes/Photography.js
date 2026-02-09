const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const photographyCollection = db.collection('photography');

// 🔹 Multer for media uploads (store temporarily in memory)
// Allow multiple files - images and videos (only 1 video)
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
const formatPhotography = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    photographyId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

// 🔹 Predefined photography & videography services
const PREDEFINED_SERVICES = [
  'Wedding Photography',
  'Pre-Wedding Shoot',
  'Engagement Photography',
  'Candid Photography',
  'Corporate Event',
  'Event Photography',
  'Wedding Videography',
  'Pre-Wedding Videography',
  'Drone Photography/Videography',
  'Traditional Photography',
  'Other'
];

// 🔹 Predefined photography service types with prices
const PHOTOGRAPHY_SERVICE_TYPES = [
  'Wedding Photography',
  'Pre-Wedding Shoot',
  'Engagement Photography',
  'Candid Photography',
  'Traditional Photography',
  'Event Photography',
  'Instant Photo Printing',
  'Photo Album design',
  'Drone Photography'
];

// 🔹 Predefined videography service types with prices
const VIDEOGRAPHY_SERVICE_TYPES = [
  'Wedding videography',
  'Cinematic videography',
  'Videography',
  'Live streaming',
  'Traditional videography',
  'Birthday videography',
  'Wedding Videography',
  'Pre-Wedding Videography',
  'Candid Videography'
];

// 🔹 Validate input payload
const validatePhotographyPayload = (payload, { isUpdate = false } = {}) => {
  const errors = [];
  const requiredFields = [
    'businessName',
    'phoneNumber',
    'serviceLocation',
    'services',
    'serviceTypeAndAmount',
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
    }
  }

  // Validate serviceTypeAndAmount array
  if (payload.serviceTypeAndAmount !== undefined) {
    if (!Array.isArray(payload.serviceTypeAndAmount)) {
      errors.push('serviceTypeAndAmount must be an array');
    } else if (payload.serviceTypeAndAmount.length === 0) {
      errors.push('At least one service type with amount is required');
    } else {
      payload.serviceTypeAndAmount.forEach((service, index) => {
        if (!service.serviceName || typeof service.serviceName !== 'string') {
          errors.push(`serviceTypeAndAmount[${index}].serviceName is required and must be a string`);
        }
        if (service.price === undefined || isNaN(Number(service.price))) {
          errors.push(`serviceTypeAndAmount[${index}].price is required and must be a number`);
        }
        if (Number(service.price) < 0) {
          errors.push(`serviceTypeAndAmount[${index}].price must be a positive number`);
        }
      });
    }
  }

  // Validate photographyDetails (optional but if provided, validate structure)
  if (payload.photographyDetails !== undefined) {
    const photoDetails = payload.photographyDetails;
    if (photoDetails.packageName !== undefined && typeof photoDetails.packageName !== 'string') {
      errors.push('photographyDetails.packageName must be a string');
    }
    if (photoDetails.price !== undefined && isNaN(Number(photoDetails.price))) {
      errors.push('photographyDetails.price must be a number');
    }
    if (photoDetails.numberOfFreeEditedPhotos !== undefined && isNaN(Number(photoDetails.numberOfFreeEditedPhotos))) {
      errors.push('photographyDetails.numberOfFreeEditedPhotos must be a number');
    }
    if (photoDetails.teamMembers !== undefined && isNaN(Number(photoDetails.teamMembers))) {
      errors.push('photographyDetails.teamMembers must be a number');
    }
    if (photoDetails.deliveryOfPhotosInDays !== undefined && isNaN(Number(photoDetails.deliveryOfPhotosInDays))) {
      errors.push('photographyDetails.deliveryOfPhotosInDays must be a number');
    }
    if (photoDetails.inclusions !== undefined && !Array.isArray(photoDetails.inclusions)) {
      errors.push('photographyDetails.inclusions must be an array');
    }
    if (photoDetails.photoDeliveryMethod !== undefined && !Array.isArray(photoDetails.photoDeliveryMethod)) {
      errors.push('photographyDetails.photoDeliveryMethod must be an array');
    }
    if (photoDetails.extraCameraOnRequest !== undefined && typeof photoDetails.extraCameraOnRequest !== 'boolean') {
      errors.push('photographyDetails.extraCameraOnRequest must be boolean');
    }
    const validPhotoDeliveryMethods = ['USB Drive', 'Online link (Google drive)', 'Printed Album', 'Disk / DVD'];
    if (photoDetails.photoDeliveryMethod) {
      photoDetails.photoDeliveryMethod.forEach((method, index) => {
        if (!validPhotoDeliveryMethods.includes(method)) {
          errors.push(`photographyDetails.photoDeliveryMethod[${index}] must be one of: ${validPhotoDeliveryMethods.join(', ')}`);
        }
      });
    }
  }

  // Validate videographyDetails (optional but if provided, validate structure)
  if (payload.videographyDetails !== undefined) {
    const videoDetails = payload.videographyDetails;
    if (videoDetails.numberOfFreeEditedVideos !== undefined && isNaN(Number(videoDetails.numberOfFreeEditedVideos))) {
      errors.push('videographyDetails.numberOfFreeEditedVideos must be a number');
    }
    if (videoDetails.deliveryOfVideosInDays !== undefined && isNaN(Number(videoDetails.deliveryOfVideosInDays))) {
      errors.push('videographyDetails.deliveryOfVideosInDays must be a number');
    }
    if (videoDetails.teamMembers !== undefined && isNaN(Number(videoDetails.teamMembers))) {
      errors.push('videographyDetails.teamMembers must be a number');
    }
    if (videoDetails.inclusions !== undefined && !Array.isArray(videoDetails.inclusions)) {
      errors.push('videographyDetails.inclusions must be an array');
    }
    if (videoDetails.videoDeliveryMethod !== undefined && !Array.isArray(videoDetails.videoDeliveryMethod)) {
      errors.push('videographyDetails.videoDeliveryMethod must be an array');
    }
    if (videoDetails.videoResolution !== undefined) {
      const validResolutions = ['4k UHD (2160p)', 'Full HD (1080p)'];
      if (!validResolutions.includes(videoDetails.videoResolution)) {
        errors.push(`videographyDetails.videoResolution must be one of: ${validResolutions.join(', ')}`);
      }
    }
    if (videoDetails.extraCameraOnRequest !== undefined && typeof videoDetails.extraCameraOnRequest !== 'boolean') {
      errors.push('videographyDetails.extraCameraOnRequest must be boolean');
    }
    const validVideoDeliveryMethods = ['USB Drive', 'Online link (Google drive)', 'Disk / DVD'];
    if (videoDetails.videoDeliveryMethod) {
      videoDetails.videoDeliveryMethod.forEach((method, index) => {
        if (!validVideoDeliveryMethods.includes(method)) {
          errors.push(`videographyDetails.videoDeliveryMethod[${index}] must be one of: ${validVideoDeliveryMethods.join(', ')}`);
        }
      });
    }
  }

  // Validate droneVideographyDetails (optional but if provided, validate structure)
  if (payload.droneVideographyDetails !== undefined) {
    const droneDetails = payload.droneVideographyDetails;
    if (droneDetails.numberOfDrones !== undefined && isNaN(Number(droneDetails.numberOfDrones))) {
      errors.push('droneVideographyDetails.numberOfDrones must be a number');
    }
    if (droneDetails.dronesVideoResolution !== undefined) {
      const validResolutions = ['4k UHD (2160p)', 'Full HD (1080p)'];
      if (!validResolutions.includes(droneDetails.dronesVideoResolution)) {
        errors.push(`droneVideographyDetails.dronesVideoResolution must be one of: ${validResolutions.join(', ')}`);
      }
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

// 🔹 POST /api/photography (Create Photography & Videography Service)
router.post(
  '/',
  verifyToken,
  upload.array('media', 20), // Allow up to 20 files (images + 1 video)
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

      if (typeof payload.serviceTypeAndAmount === 'string') {
        try {
          payload.serviceTypeAndAmount = JSON.parse(payload.serviceTypeAndAmount);
        } catch {
          return res.status(400).json({
            status: 'error',
            message: 'Invalid serviceTypeAndAmount JSON format',
          });
        }
      }

      if (typeof payload.photographyDetails === 'string') {
        try {
          payload.photographyDetails = JSON.parse(payload.photographyDetails);
        } catch {
          payload.photographyDetails = {};
        }
      }

      if (typeof payload.videographyDetails === 'string') {
        try {
          payload.videographyDetails = JSON.parse(payload.videographyDetails);
        } catch {
          payload.videographyDetails = {};
        }
      }

      if (typeof payload.droneVideographyDetails === 'string') {
        try {
          payload.droneVideographyDetails = JSON.parse(payload.droneVideographyDetails);
        } catch {
          payload.droneVideographyDetails = {};
        }
      }

      // Further parse inclusions and delivery methods if they are strings within the detail objects
      if (payload.photographyDetails) {
        if (typeof payload.photographyDetails.inclusions === 'string') {
          try { payload.photographyDetails.inclusions = JSON.parse(payload.photographyDetails.inclusions); } catch { payload.photographyDetails.inclusions = [payload.photographyDetails.inclusions]; }
        }
        if (typeof payload.photographyDetails.photoDeliveryMethod === 'string') {
          try { payload.photographyDetails.photoDeliveryMethod = JSON.parse(payload.photographyDetails.photoDeliveryMethod); } catch { payload.photographyDetails.photoDeliveryMethod = [payload.photographyDetails.photoDeliveryMethod]; }
        }
      }

      if (payload.videographyDetails) {
        if (typeof payload.videographyDetails.inclusions === 'string') {
          try { payload.videographyDetails.inclusions = JSON.parse(payload.videographyDetails.inclusions); } catch { payload.videographyDetails.inclusions = [payload.videographyDetails.inclusions]; }
        }
        if (typeof payload.videographyDetails.videoDeliveryMethod === 'string') {
          try { payload.videographyDetails.videoDeliveryMethod = JSON.parse(payload.videographyDetails.videoDeliveryMethod); } catch { payload.videographyDetails.videoDeliveryMethod = [payload.videographyDetails.videoDeliveryMethod]; }
        }
      }

      if (typeof payload.mediaMetadata === 'string') {
        try {
          payload.mediaMetadata = JSON.parse(payload.mediaMetadata);
        } catch {
          payload.mediaMetadata = [];
        }
      }

      // Convert booleans
      if (payload.photographyDetails?.extraCameraOnRequest !== undefined) {
        payload.photographyDetails.extraCameraOnRequest =
          payload.photographyDetails.extraCameraOnRequest === 'true' ||
          payload.photographyDetails.extraCameraOnRequest === true;
      }
      if (payload.videographyDetails?.extraCameraOnRequest !== undefined) {
        payload.videographyDetails.extraCameraOnRequest =
          payload.videographyDetails.extraCameraOnRequest === 'true' ||
          payload.videographyDetails.extraCameraOnRequest === true;
      }
      payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      // Convert numeric fields
      if (payload.photographyDetails) {
        if (payload.photographyDetails.price !== undefined) {
          payload.photographyDetails.price = Number(payload.photographyDetails.price);
        }
        if (payload.photographyDetails.numberOfFreeEditedPhotos !== undefined) {
          payload.photographyDetails.numberOfFreeEditedPhotos = Number(payload.photographyDetails.numberOfFreeEditedPhotos);
        }
        if (payload.photographyDetails.teamMembers !== undefined) {
          payload.photographyDetails.teamMembers = Number(payload.photographyDetails.teamMembers);
        }
        if (payload.photographyDetails.deliveryOfPhotosInDays !== undefined) {
          payload.photographyDetails.deliveryOfPhotosInDays = Number(payload.photographyDetails.deliveryOfPhotosInDays);
        }
      }

      if (payload.videographyDetails) {
        if (payload.videographyDetails.numberOfFreeEditedVideos !== undefined) {
          payload.videographyDetails.numberOfFreeEditedVideos = Number(payload.videographyDetails.numberOfFreeEditedVideos);
        }
        if (payload.videographyDetails.deliveryOfVideosInDays !== undefined) {
          payload.videographyDetails.deliveryOfVideosInDays = Number(payload.videographyDetails.deliveryOfVideosInDays);
        }
        if (payload.videographyDetails.teamMembers !== undefined) {
          payload.videographyDetails.teamMembers = Number(payload.videographyDetails.teamMembers);
        }
      }

      if (payload.droneVideographyDetails?.numberOfDrones !== undefined) {
        payload.droneVideographyDetails.numberOfDrones = Number(payload.droneVideographyDetails.numberOfDrones);
      }

      // Convert serviceTypeAndAmount prices
      if (Array.isArray(payload.serviceTypeAndAmount)) {
        payload.serviceTypeAndAmount = payload.serviceTypeAndAmount.map(s => ({
          serviceName: s.serviceName,
          price: Number(s.price),
        }));
      }

      const errors = validatePhotographyPayload(payload);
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
        const folder = fileType === 'video' ? 'photography/videos' : 'photography/images';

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
          tagService: metadata.tagService || payload.serviceTypeAndAmount[0]?.serviceName || 'General',
          description: metadata.description || '',
          filename: file.originalname,
          mimetype: file.mimetype,
        });
      }

      // If media metadata is provided separately
      if (Array.isArray(payload.media) && payload.media.length > 0) {
        payload.media.forEach((mediaItem, index) => {
          if (index < mediaItems.length) {
            if (mediaItem.tagService) mediaItems[index].tagService = mediaItem.tagService;
            if (mediaItem.description !== undefined) mediaItems[index].description = mediaItem.description;
          } else {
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
      const docRef = await photographyCollection.add({
        vendorId,
        businessName: payload.businessName,
        phoneNumber: payload.phoneNumber,
        serviceLocation: payload.serviceLocation,
        services: payload.services, // Array of selected service names
        serviceTypeAndAmount: payload.serviceTypeAndAmount, // Array of {serviceName, price}
        photographyDetails: payload.photographyDetails || null,
        videographyDetails: payload.videographyDetails || null,
        droneVideographyDetails: payload.droneVideographyDetails || null,
        media: mediaItems,
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      // Update vendor profile with service and onboarding status
      await db.collection('vendors').doc(vendorId).update({
        service: 'Photography',
        is_onboarded: true
      });

      res.status(201).json({
        status: 'success',
        message: 'Photography & Videography service created successfully',
        data: formatPhotography(created),
      });
    } catch (error) {
      console.error('Photography service creation failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 GET /api/photography (Get all photography services by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await photographyCollection.where('vendorId', '==', vendorId).get();
    const photographyServices = snapshot.docs.map(formatPhotography).filter(Boolean);

    res.json({
      status: 'success',
      count: photographyServices.length,
      data: photographyServices,
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/photography/:id (Get single photography service by ID)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const photographyId = req.params.id;

    const doc = await photographyCollection.doc(photographyId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Photography service not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This photography service belongs to another vendor.',
      });
    }

    res.json({
      status: 'success',
      data: formatPhotography(doc),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/photography/services/predefined (Get predefined service list)
router.get('/services/predefined', (req, res) => {
  res.json({
    status: 'success',
    data: {
      services: PREDEFINED_SERVICES,
      photographyServiceTypes: PHOTOGRAPHY_SERVICE_TYPES,
      videographyServiceTypes: VIDEOGRAPHY_SERVICE_TYPES,
    },
  });
});

// 🔹 PUT /api/photography/:id (Update Photography Service)
router.put(
  '/:id',
  verifyToken,
  upload.array('media', 20),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const photographyId = req.params.id;
      const payload = req.body || {};

      const docRef = photographyCollection.doc(photographyId);
      const doc = await docRef.get();

      if (!doc.exists) {
        return res.status(404).json({
          status: 'error',
          message: 'Photography service not found',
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

      if (typeof payload.serviceTypeAndAmount === 'string') {
        try {
          payload.serviceTypeAndAmount = JSON.parse(payload.serviceTypeAndAmount);
        } catch {
          return res.status(400).json({
            status: 'error',
            message: 'Invalid serviceTypeAndAmount JSON format',
          });
        }
      }

      if (typeof payload.photographyDetails === 'string') {
        try {
          payload.photographyDetails = JSON.parse(payload.photographyDetails);
        } catch {
          payload.photographyDetails = {};
        }
      }

      if (typeof payload.videographyDetails === 'string') {
        try {
          payload.videographyDetails = JSON.parse(payload.videographyDetails);
        } catch {
          payload.videographyDetails = {};
        }
      }

      if (typeof payload.droneVideographyDetails === 'string') {
        try {
          payload.droneVideographyDetails = JSON.parse(payload.droneVideographyDetails);
        } catch {
          payload.droneVideographyDetails = {};
        }
      }

      // Further parse inclusions and delivery methods if they are strings within the detail objects
      if (payload.photographyDetails) {
        if (typeof payload.photographyDetails.inclusions === 'string') {
          try { payload.photographyDetails.inclusions = JSON.parse(payload.photographyDetails.inclusions); } catch { payload.photographyDetails.inclusions = [payload.photographyDetails.inclusions]; }
        }
        if (typeof payload.photographyDetails.photoDeliveryMethod === 'string') {
          try { payload.photographyDetails.photoDeliveryMethod = JSON.parse(payload.photographyDetails.photoDeliveryMethod); } catch { payload.photographyDetails.photoDeliveryMethod = [payload.photographyDetails.photoDeliveryMethod]; }
        }
      }

      if (payload.videographyDetails) {
        if (typeof payload.videographyDetails.inclusions === 'string') {
          try { payload.videographyDetails.inclusions = JSON.parse(payload.videographyDetails.inclusions); } catch { payload.videographyDetails.inclusions = [payload.videographyDetails.inclusions]; }
        }
        if (typeof payload.videographyDetails.videoDeliveryMethod === 'string') {
          try { payload.videographyDetails.videoDeliveryMethod = JSON.parse(payload.videographyDetails.videoDeliveryMethod); } catch { payload.videographyDetails.videoDeliveryMethod = [payload.videographyDetails.videoDeliveryMethod]; }
        }
      }

      if (typeof payload.mediaMetadata === 'string') {
        try {
          payload.mediaMetadata = JSON.parse(payload.mediaMetadata);
        } catch {
          payload.mediaMetadata = [];
        }
      }

      // Convert booleans
      if (payload.photographyDetails?.extraCameraOnRequest !== undefined) {
        payload.photographyDetails.extraCameraOnRequest =
          payload.photographyDetails.extraCameraOnRequest === 'true' ||
          payload.photographyDetails.extraCameraOnRequest === true;
      }
      if (payload.videographyDetails?.extraCameraOnRequest !== undefined) {
        payload.videographyDetails.extraCameraOnRequest =
          payload.videographyDetails.extraCameraOnRequest === 'true' ||
          payload.videographyDetails.extraCameraOnRequest === true;
      }
      if (payload.termsAccepted !== undefined) payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      // Convert numeric fields
      if (payload.photographyDetails) {
        if (payload.photographyDetails.price !== undefined) {
          payload.photographyDetails.price = Number(payload.photographyDetails.price);
        }
        if (payload.photographyDetails.numberOfFreeEditedPhotos !== undefined) {
          payload.photographyDetails.numberOfFreeEditedPhotos = Number(payload.photographyDetails.numberOfFreeEditedPhotos);
        }
        if (payload.photographyDetails.teamMembers !== undefined) {
          payload.photographyDetails.teamMembers = Number(payload.photographyDetails.teamMembers);
        }
        if (payload.photographyDetails.deliveryOfPhotosInDays !== undefined) {
          payload.photographyDetails.deliveryOfPhotosInDays = Number(payload.photographyDetails.deliveryOfPhotosInDays);
        }
      }

      if (payload.videographyDetails) {
        if (payload.videographyDetails.numberOfFreeEditedVideos !== undefined) {
          payload.videographyDetails.numberOfFreeEditedVideos = Number(payload.videographyDetails.numberOfFreeEditedVideos);
        }
        if (payload.videographyDetails.deliveryOfVideosInDays !== undefined) {
          payload.videographyDetails.deliveryOfVideosInDays = Number(payload.videographyDetails.deliveryOfVideosInDays);
        }
        if (payload.videographyDetails.teamMembers !== undefined) {
          payload.videographyDetails.teamMembers = Number(payload.videographyDetails.teamMembers);
        }
      }

      if (payload.droneVideographyDetails?.numberOfDrones !== undefined) {
        payload.droneVideographyDetails.numberOfDrones = Number(payload.droneVideographyDetails.numberOfDrones);
      }

      // Convert serviceTypeAndAmount prices
      if (Array.isArray(payload.serviceTypeAndAmount)) {
        payload.serviceTypeAndAmount = payload.serviceTypeAndAmount.map(s => ({
          serviceName: s.serviceName,
          price: Number(s.price),
        }));
      }

      const errors = validatePhotographyPayload(payload, { isUpdate: true });
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Handle Media - similar to Florist logic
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

      // Check existing video count
      const existingVideos = mediaItems.filter(m => m.type === 'video').length;

      // Process new uploaded files
      const mediaFiles = req.files || [];
      const newVideoFiles = mediaFiles.filter(f => getFileType(f.mimetype) === 'video');

      if (existingVideos + newVideoFiles.length > 1) {
        return res.status(400).json({
          status: 'error',
          message: 'Only one video is allowed in total.',
        });
      }

      // Upload new files
      for (let i = 0; i < mediaFiles.length; i++) {
        const file = mediaFiles[i];
        const fileType = getFileType(file.mimetype);
        const folder = fileType === 'video' ? 'photography/videos' : 'photography/images';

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
          tagService: metadata.tagService || (payload.serviceTypeAndAmount && payload.serviceTypeAndAmount[0]?.serviceName) || 'General',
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
        message: 'Photography service updated successfully',
        data: formatPhotography(updatedDoc),
      });
    } catch (error) {
      console.error('Photography update failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 DELETE /api/photography/:id (Delete Photography Service)
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const photographyId = req.params.id;

    const docRef = photographyCollection.doc(photographyId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Photography service not found',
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
      message: 'Photography service deleted successfully',
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

module.exports = router;

