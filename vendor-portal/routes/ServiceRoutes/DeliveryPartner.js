const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const deliveryPartnerCollection = db.collection('deliveryPartner');

// 🔹 Multer for media uploads (store temporarily in memory)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit for consistency
});

// 🔹 Format Firestore timestamp
const formatTimestamp = (value) => {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  return value;
};

// 🔹 Format Firestore document
const formatDeliveryPartner = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    deliveryPartnerId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

// 🔹 Validate input payload
const validateDeliveryPartnerPayload = (payload) => {
  const errors = [];
  const requiredFields = [
    'fullName',
    'phoneNumber',
    'vehicleName',
    'vehicleNumber',
  ];

  requiredFields.forEach((f) => {
    if (payload[f] === undefined) errors.push(`${f} is required`);
  });

  // Validate fullName is a string
  if (payload.fullName !== undefined && typeof payload.fullName !== 'string') {
    errors.push('fullName must be a string');
  }

  // Validate phoneNumber is a string
  if (payload.phoneNumber !== undefined && typeof payload.phoneNumber !== 'string') {
    errors.push('phoneNumber must be a string');
  }

  // Validate vehicleName is a string
  if (payload.vehicleName !== undefined && typeof payload.vehicleName !== 'string') {
    errors.push('vehicleName must be a string');
  }

  // Validate vehicleNumber is a string
  if (payload.vehicleNumber !== undefined && typeof payload.vehicleNumber !== 'string') {
    errors.push('vehicleNumber must be a string');
  }

  // Validate media array (optional)
  if (payload.media !== undefined) {
    if (!Array.isArray(payload.media)) {
      errors.push('media must be an array');
    } else {
      payload.media.forEach((m, index) => {
        if (!m.tagService || typeof m.tagService !== 'string') {
          errors.push(`media[${index}].tagService is required (e.g., 'Selfie', 'ID Proof', 'Driving License', 'RC')`);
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

// 🔹 POST /api/delivery-partner (Create Delivery Partner)
router.post(
  '/',
  verifyToken,
  upload.fields([
    { name: 'selfie', maxCount: 1 },
    { name: 'idProof', maxCount: 5 },
    { name: 'drivingLicense', maxCount: 1 },
    { name: 'registrationCertificate', maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Convert termsAccepted to boolean
      payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      const errors = validateDeliveryPartnerPayload(payload);
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Upload media to Firebase Storage
      const mediaItems = [];
      const fileFields = [
        { name: 'selfie', tag: 'Selfie' },
        { name: 'idProof', tag: 'ID Proof' },
        { name: 'drivingLicense', tag: 'Driving License' },
        { name: 'registrationCertificate', tag: 'Registration Certificate (RC)' }
      ];

      for (const field of fileFields) {
        const files = req.files[field.name] || [];
        for (const file of files) {
          const fileType = getFileType(file.mimetype);
          const folder = `deliveryPartner/verification/${fileType}s`;

          const mediaUrl = await uploadMediaToFirebase(
            file.buffer,
            file.originalname,
            folder,
            file.mimetype
          );

          mediaItems.push({
            url: mediaUrl,
            type: fileType,
            tagService: field.tag,
            description: '', // UI has no description field for these
            filename: file.originalname,
            mimetype: file.mimetype,
          });
        }
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await deliveryPartnerCollection.add({
        vendorId,
        fullName: payload.fullName,
        phoneNumber: payload.phoneNumber,
        vehicleName: payload.vehicleName,
        vehicleNumber: payload.vehicleNumber,
        media: mediaItems,
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      // Update vendor profile with service and onboarding status
      await db.collection('vendors').doc(vendorId).update({
        service: 'DeliveryPartner',
        is_onboarded: true
      });

      res.status(201).json({
        status: 'success',
        message: 'Delivery partner registered successfully',
        data: formatDeliveryPartner(created),
      });
    } catch (error) {
      console.error('Delivery partner registration failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 GET /api/delivery-partner (Get all delivery partners by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await deliveryPartnerCollection.where('vendorId', '==', vendorId).get();
    const deliveryPartners = snapshot.docs.map(formatDeliveryPartner).filter(Boolean);

    res.json({
      status: 'success',
      count: deliveryPartners.length,
      data: deliveryPartners,
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/delivery-partner/:id (Get single delivery partner by ID)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const deliveryPartnerId = req.params.id;

    const doc = await deliveryPartnerCollection.doc(deliveryPartnerId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Delivery partner not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This delivery partner belongs to another vendor.',
      });
    }

    res.json({
      status: 'success',
      data: formatDeliveryPartner(doc),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 PUT /api/delivery-partner/:id (Update delivery partner)
router.put(
  '/:id',
  verifyToken,
  upload.fields([
    { name: 'selfie', maxCount: 1 },
    { name: 'idProof', maxCount: 5 },
    { name: 'drivingLicense', maxCount: 1 },
    { name: 'registrationCertificate', maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const deliveryPartnerId = req.params.id;
      const payload = req.body || {};

      const docRef = deliveryPartnerCollection.doc(deliveryPartnerId);
      const doc = await docRef.get();

      if (!doc.exists) {
        return res.status(404).json({
          status: 'error',
          message: 'Delivery partner not found',
        });
      }

      const existingData = doc.data();
      if (existingData.vendorId !== vendorId) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied',
        });
      }

      // Convert termsAccepted to boolean
      if (payload.termsAccepted !== undefined) payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      const errors = validateDeliveryPartnerPayload(payload);
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Handle media updates - existing or new specific field uploads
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

      const fileFields = [
        { name: 'selfie', tag: 'Selfie' },
        { name: 'idProof', tag: 'ID Proof' },
        { name: 'drivingLicense', tag: 'Driving License' },
        { name: 'registrationCertificate', tag: 'Registration Certificate (RC)' }
      ];

      for (const field of fileFields) {
        const files = req.files[field.name] || [];
        for (const file of files) {
          const fileType = getFileType(file.mimetype);
          const folder = `deliveryPartner/verification/${fileType}s`;

          const mediaUrl = await uploadMediaToFirebase(
            file.buffer,
            file.originalname,
            folder,
            file.mimetype
          );

          mediaItems.push({
            url: mediaUrl,
            type: fileType,
            tagService: field.tag,
            description: '',
            filename: file.originalname,
            mimetype: file.mimetype,
          });
        }
      }

      const updateData = {
        ...payload,
        media: mediaItems,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      await docRef.update(updateData);
      const updated = await docRef.get();

      res.json({
        status: 'success',
        message: 'Delivery partner updated successfully',
        data: formatDeliveryPartner(updated),
      });
    } catch (error) {
      console.error('Delivery partner update failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 DELETE /api/delivery-partner/:id (Delete Delivery Partner Service)
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const deliveryPartnerId = req.params.id;

    const docRef = deliveryPartnerCollection.doc(deliveryPartnerId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Delivery partner not found',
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
      message: 'Delivery partner deleted successfully',
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

module.exports = router;

