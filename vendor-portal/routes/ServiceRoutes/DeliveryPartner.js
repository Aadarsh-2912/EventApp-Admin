const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const deliveryPartnerCollection = db.collection('deliveryPartner');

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

// 🔹 POST /api/delivery-partner (Create Delivery Partner)
router.post(
  '/',
  verifyToken,
  upload.fields([
    { name: 'selfie', maxCount: 1 },
    { name: 'idProof', maxCount: 5 }, // Multiple ID proofs allowed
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

      // Upload verification files
      const selfieFile = req.files.selfie ? req.files.selfie[0] : null;
      const idProofFiles = req.files.idProof || [];
      const drivingLicenseFile = req.files.drivingLicense ? req.files.drivingLicense[0] : null;
      const registrationCertificateFile = req.files.registrationCertificate ? req.files.registrationCertificate[0] : null;

      let selfieUrl = null;
      if (selfieFile) {
        selfieUrl = await uploadImageToFirebase(
          selfieFile.buffer,
          selfieFile.originalname,
          'deliveryPartner/verification/selfie'
        );
      }

      const idProofUrls = [];
      for (const file of idProofFiles) {
        const url = await uploadImageToFirebase(
          file.buffer,
          file.originalname,
          'deliveryPartner/verification/idProof'
        );
        idProofUrls.push(url);
      }

      let drivingLicenseUrl = null;
      if (drivingLicenseFile) {
        drivingLicenseUrl = await uploadImageToFirebase(
          drivingLicenseFile.buffer,
          drivingLicenseFile.originalname,
          'deliveryPartner/verification/drivingLicense'
        );
      }

      let registrationCertificateUrl = null;
      if (registrationCertificateFile) {
        registrationCertificateUrl = await uploadImageToFirebase(
          registrationCertificateFile.buffer,
          registrationCertificateFile.originalname,
          'deliveryPartner/verification/registrationCertificate'
        );
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await deliveryPartnerCollection.add({
        vendorId,
        fullName: payload.fullName,
        phoneNumber: payload.phoneNumber,
        vehicleName: payload.vehicleName,
        vehicleNumber: payload.vehicleNumber,
        verification: {
          selfie: selfieUrl,
          idProof: idProofUrls,
          drivingLicense: drivingLicenseUrl,
          registrationCertificate: registrationCertificateUrl,
        },
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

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

      // Update basic fields
      const updateData = {};
      if (payload.fullName !== undefined) updateData.fullName = payload.fullName;
      if (payload.phoneNumber !== undefined) updateData.phoneNumber = payload.phoneNumber;
      if (payload.vehicleName !== undefined) updateData.vehicleName = payload.vehicleName;
      if (payload.vehicleNumber !== undefined) updateData.vehicleNumber = payload.vehicleNumber;

      // Handle verification file uploads
      const verification = { ...data.verification };

      if (req.files.selfie && req.files.selfie[0]) {
        verification.selfie = await uploadImageToFirebase(
          req.files.selfie[0].buffer,
          req.files.selfie[0].originalname,
          'deliveryPartner/verification/selfie'
        );
      }

      if (req.files.idProof && req.files.idProof.length > 0) {
        const newIdProofUrls = [];
        for (const file of req.files.idProof) {
          const url = await uploadImageToFirebase(
            file.buffer,
            file.originalname,
            'deliveryPartner/verification/idProof'
          );
          newIdProofUrls.push(url);
        }
        verification.idProof = [...(verification.idProof || []), ...newIdProofUrls];
      }

      if (req.files.drivingLicense && req.files.drivingLicense[0]) {
        verification.drivingLicense = await uploadImageToFirebase(
          req.files.drivingLicense[0].buffer,
          req.files.drivingLicense[0].originalname,
          'deliveryPartner/verification/drivingLicense'
        );
      }

      if (req.files.registrationCertificate && req.files.registrationCertificate[0]) {
        verification.registrationCertificate = await uploadImageToFirebase(
          req.files.registrationCertificate[0].buffer,
          req.files.registrationCertificate[0].originalname,
          'deliveryPartner/verification/registrationCertificate'
        );
      }

      updateData.verification = verification;
      updateData.updatedAt = admin.firestore.FieldValue.serverTimestamp();

      await deliveryPartnerCollection.doc(deliveryPartnerId).update(updateData);

      const updated = await deliveryPartnerCollection.doc(deliveryPartnerId).get();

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

