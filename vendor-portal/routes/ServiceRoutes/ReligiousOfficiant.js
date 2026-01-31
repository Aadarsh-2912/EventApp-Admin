const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const religiousOfficiantCollection = db.collection('religiousOfficiant');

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
const formatReligiousOfficiant = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    religiousOfficiantId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

// 🔹 Predefined religions
const PREDEFINED_RELIGIONS = [
  'Hinduism',
  'Islam',
  'Christianity',
  'Sikhism',
  'Buddhism',
  'Jainism',
  'Judaism',
  'Other'
];

// 🔹 Predefined ceremonies
const PREDEFINED_CEREMONIES = [
  'Marriage',
  'Engagement',
  'Naming Ceremony',
  'Thread Ceremony',
  'Funeral Rites',
  'Religious Festivals',
  'Other'
];

// 🔹 Predefined languages
const PREDEFINED_LANGUAGES = [
  'Hindi',
  'English',
  'Telugu',
  'Urdu',
  'Marathi',
  'Tamil',
  'Bengali',
  'Gujarati',
  'Kannada',
  'Malayalam',
  'Punjabi',
  'Other'
];

// 🔹 Validate input payload
const validateReligiousOfficiantPayload = (payload, { isUpdate = false } = {}) => {
  const errors = [];
  const requiredFields = [
    'fullName',
    'religion',
    'ceremoniesPerformed',
    'languagesSpoken',
    'experience',
    'ceremonyFee',
    'travelingFee',
  ];

  requiredFields.forEach((f) => {
    if (!isUpdate && payload[f] === undefined) errors.push(`${f} is required`);
  });

  // Validate fullName is a string
  if (payload.fullName !== undefined && typeof payload.fullName !== 'string') {
    errors.push('fullName must be a string');
  }

  // Validate religion
  if (payload.religion !== undefined && typeof payload.religion !== 'string') {
    errors.push('religion must be a string');
  }

  // Validate ceremoniesPerformed array
  if (payload.ceremoniesPerformed !== undefined) {
    if (!Array.isArray(payload.ceremoniesPerformed)) {
      errors.push('ceremoniesPerformed must be an array');
    } else if (payload.ceremoniesPerformed.length === 0) {
      errors.push('At least one ceremony must be selected');
    } else {
      payload.ceremoniesPerformed.forEach((ceremony, index) => {
        if (typeof ceremony !== 'string') {
          errors.push(`ceremoniesPerformed[${index}] must be a string`);
        }
      });
    }
  }

  // Validate languagesSpoken array
  if (payload.languagesSpoken !== undefined) {
    if (!Array.isArray(payload.languagesSpoken)) {
      errors.push('languagesSpoken must be an array');
    } else if (payload.languagesSpoken.length === 0) {
      errors.push('At least one language must be selected');
    } else {
      payload.languagesSpoken.forEach((language, index) => {
        if (typeof language !== 'string') {
          errors.push(`languagesSpoken[${index}] must be a string`);
        }
      });
    }
  }

  // Validate experience is a number
  if (payload.experience !== undefined && isNaN(Number(payload.experience))) {
    errors.push('experience must be a number');
  }
  if (payload.experience !== undefined && Number(payload.experience) < 0) {
    errors.push('experience must be a positive number');
  }

  // Validate ceremonyFee is a number
  if (payload.ceremonyFee !== undefined && isNaN(Number(payload.ceremonyFee))) {
    errors.push('ceremonyFee must be a number');
  }
  if (payload.ceremonyFee !== undefined && Number(payload.ceremonyFee) < 0) {
    errors.push('ceremonyFee must be a positive number');
  }

  // Validate travelingFee is a number and doesn't exceed ₹500
  if (payload.travelingFee !== undefined && isNaN(Number(payload.travelingFee))) {
    errors.push('travelingFee must be a number');
  }
  if (payload.travelingFee !== undefined && Number(payload.travelingFee) < 0) {
    errors.push('travelingFee must be a positive number');
  }
  if (payload.travelingFee !== undefined && Number(payload.travelingFee) > 500) {
    errors.push('travelingFee must not exceed ₹500');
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

// 🔹 POST /api/religious-officiant (Create Religious Officiant Service)
router.post(
  '/',
  verifyToken,
  upload.fields([
    { name: 'selfie', maxCount: 1 },
    { name: 'idProof', maxCount: 5 }, // Multiple ID proofs allowed
    { name: 'religiousCertification', maxCount: 5 }, // Multiple certifications allowed
  ]),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Parse arrays if they're strings
      if (typeof payload.ceremoniesPerformed === 'string') {
        try {
          payload.ceremoniesPerformed = JSON.parse(payload.ceremoniesPerformed);
        } catch {
          payload.ceremoniesPerformed = [payload.ceremoniesPerformed];
        }
      }

      if (typeof payload.languagesSpoken === 'string') {
        try {
          payload.languagesSpoken = JSON.parse(payload.languagesSpoken);
        } catch {
          payload.languagesSpoken = [payload.languagesSpoken];
        }
      }

      // Convert numeric fields
      if (payload.experience !== undefined) {
        payload.experience = Number(payload.experience);
      }
      if (payload.ceremonyFee !== undefined) {
        payload.ceremonyFee = Number(payload.ceremonyFee);
      }
      if (payload.travelingFee !== undefined) {
        payload.travelingFee = Number(payload.travelingFee);
      }

      // Convert termsAccepted to boolean
      payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      const errors = validateReligiousOfficiantPayload(payload);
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
      const certificationFiles = req.files.religiousCertification || [];

      let selfieUrl = null;
      if (selfieFile) {
        selfieUrl = await uploadImageToFirebase(
          selfieFile.buffer,
          selfieFile.originalname,
          'religiousOfficiant/verification/selfie'
        );
      }

      const idProofUrls = [];
      for (const file of idProofFiles) {
        const url = await uploadImageToFirebase(
          file.buffer,
          file.originalname,
          'religiousOfficiant/verification/idProof'
        );
        idProofUrls.push(url);
      }

      const certificationUrls = [];
      for (const file of certificationFiles) {
        const url = await uploadImageToFirebase(
          file.buffer,
          file.originalname,
          'religiousOfficiant/verification/certification'
        );
        certificationUrls.push(url);
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await religiousOfficiantCollection.add({
        vendorId,
        fullName: payload.fullName,
        religion: payload.religion,
        ceremoniesPerformed: payload.ceremoniesPerformed,
        languagesSpoken: payload.languagesSpoken,
        experience: payload.experience,
        ceremonyFee: payload.ceremonyFee,
        travelingFee: payload.travelingFee,
        verification: {
          selfie: selfieUrl,
          idProof: idProofUrls,
          religiousCertification: certificationUrls,
        },
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      res.status(201).json({
        status: 'success',
        message: 'Religious officiant service created successfully',
        data: formatReligiousOfficiant(created),
      });
    } catch (error) {
      console.error('Religious officiant service creation failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 GET /api/religious-officiant (Get all religious officiant services by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await religiousOfficiantCollection.where('vendorId', '==', vendorId).get();
    const religiousOfficiants = snapshot.docs.map(formatReligiousOfficiant).filter(Boolean);

    res.json({
      status: 'success',
      count: religiousOfficiants.length,
      data: religiousOfficiants,
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/religious-officiant/:id (Get single religious officiant service by ID)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const religiousOfficiantId = req.params.id;

    const doc = await religiousOfficiantCollection.doc(religiousOfficiantId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Religious officiant service not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This religious officiant service belongs to another vendor.',
      });
    }

    res.json({
      status: 'success',
      data: formatReligiousOfficiant(doc),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/religious-officiant/options/predefined (Get predefined options)
router.get('/options/predefined', (req, res) => {
  res.json({
    status: 'success',
    data: {
      religions: PREDEFINED_RELIGIONS,
      ceremonies: PREDEFINED_CEREMONIES,
      languages: PREDEFINED_LANGUAGES,
    },
  });
});

// 🔹 PUT /api/religious-officiant/:id (Update Religious Officiant Service)
router.put(
  '/:id',
  verifyToken,
  upload.fields([
    { name: 'selfie', maxCount: 1 },
    { name: 'idProof', maxCount: 5 },
    { name: 'religiousCertification', maxCount: 5 },
  ]),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const officiantId = req.params.id;
      const payload = req.body || {};

      const docRef = religiousOfficiantCollection.doc(officiantId);
      const doc = await docRef.get();

      if (!doc.exists) {
        return res.status(404).json({
          status: 'error',
          message: 'Religious officiant service not found',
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
      if (typeof payload.ceremoniesPerformed === 'string') {
        try {
          payload.ceremoniesPerformed = JSON.parse(payload.ceremoniesPerformed);
        } catch {
          payload.ceremoniesPerformed = [payload.ceremoniesPerformed];
        }
      }

      if (typeof payload.languagesSpoken === 'string') {
        try {
          payload.languagesSpoken = JSON.parse(payload.languagesSpoken);
        } catch {
          payload.languagesSpoken = [payload.languagesSpoken];
        }
      }

      // Convert numeric fields
      if (payload.experience !== undefined) payload.experience = Number(payload.experience);
      if (payload.ceremonyFee !== undefined) payload.ceremonyFee = Number(payload.ceremonyFee);
      if (payload.travelingFee !== undefined) payload.travelingFee = Number(payload.travelingFee);

      // Convert termsAccepted to boolean
      if (payload.termsAccepted !== undefined) payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      const errors = validateReligiousOfficiantPayload(payload, { isUpdate: true });
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Handle Verification Files
      const verification = { ...(existingData.verification || {}) };

      // Update basic fields in verification object if need be, but here we update files
      // If we want to support deleting files, we'd need a way to specify which to remove.
      // For now, we only support appending/replacing.

      // Selfie (Replace)
      const selfieFile = req.files.selfie ? req.files.selfie[0] : null;
      if (selfieFile) {
        verification.selfie = await uploadImageToFirebase(
          selfieFile.buffer,
          selfieFile.originalname,
          'religiousOfficiant/verification/selfie'
        );
      }

      // ID Proof (Append)
      const idProofFiles = req.files.idProof || [];
      if (idProofFiles.length > 0) {
        const newIdProofUrls = [];
        for (const file of idProofFiles) {
          const url = await uploadImageToFirebase(
            file.buffer,
            file.originalname,
            'religiousOfficiant/verification/idProof'
          );
          newIdProofUrls.push(url);
        }
        verification.idProof = [...(verification.idProof || []), ...newIdProofUrls];
      }

      // Certification (Append)
      const certificationFiles = req.files.religiousCertification || [];
      if (certificationFiles.length > 0) {
        const newCertUrls = [];
        for (const file of certificationFiles) {
          const url = await uploadImageToFirebase(
            file.buffer,
            file.originalname,
            'religiousOfficiant/verification/certification'
          );
          newCertUrls.push(url);
        }
        verification.religiousCertification = [...(verification.religiousCertification || []), ...newCertUrls];
      }

      const updateData = {
        ...payload,
        verification,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      await docRef.update(updateData);
      const updatedDoc = await docRef.get();

      res.json({
        status: 'success',
        message: 'Religious officiant service updated successfully',
        data: formatReligiousOfficiant(updatedDoc),
      });
    } catch (error) {
      console.error('Religious officiant update failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 DELETE /api/religious-officiant/:id (Delete Religious Officiant Service)
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const officiantId = req.params.id;

    const docRef = religiousOfficiantCollection.doc(officiantId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Religious officiant service not found',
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
      message: 'Religious officiant service deleted successfully',
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

module.exports = router;

