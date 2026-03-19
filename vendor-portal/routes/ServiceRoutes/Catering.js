const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const cateringCollection = db.collection('catering');
const upcomingEventsCollection = db.collection('cateringUpcomingEvents');

// 🔹 Multer for image uploads (store temporarily in memory)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// 🔹 Format Firestore timestamp
const formatTimestamp = (value) => {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  return value;
};

// 🔹 Format Firestore document
const formatCatering = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    cateringId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

const formatUpcomingEvent = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    id: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

// 🔹 Validate input payload
const validateCateringPayload = (payload, { isUpdate = false } = {}) => {
  const errors = [];
  const requiredFields = [
    'businessName',
    'phoneNumber',
    'serviceLocation',
  ];

  requiredFields.forEach((f) => {
    if (!isUpdate && payload[f] === undefined) errors.push(`${f} is required`);
  });

  if (!isUpdate && !payload.packageDetails) {
    errors.push('packageDetails is required');
  } else if (payload.packageDetails) {
    const pkg = payload.packageDetails;
    const pkgRequired = ['packageName', 'foodType', 'pricePerPlate', 'minOrderSize', 'maxOrderSize'];
    pkgRequired.forEach(f => {
      if (!isUpdate && pkg[f] === undefined) errors.push(`packageDetails.${f} is required`);
    });
  }

  // Validate dishes array
  if (payload.dishes !== undefined) {
    if (!Array.isArray(payload.dishes)) {
      errors.push('dishes must be an array');
    } else {
      payload.dishes.forEach((dish, index) => {
        if (!dish.dishName) errors.push(`dishes[${index}].dishName is required`);
        if (dish.price === undefined || isNaN(Number(dish.price))) {
          errors.push(`dishes[${index}].price must be a number`);
        }
      });
    }
  }

  return errors;
};

// 🔹 Helper: Upload image to Firebase Storage
async function uploadToFirebase(fileBuffer, filename, folder) {
  const file = bucket.file(`${folder}/${Date.now()}_${filename}`);
  await file.save(fileBuffer, {
    metadata: { contentType: 'image/jpeg' },
  });
  await file.makePublic();
  return file.publicUrl();
}

// 🔹 POST /api/catering (Create Catering Service)
router.post(
  '/',
  verifyToken,
  upload.fields([{ name: 'dishImages', maxCount: 20 }]),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Parse JSON strings
      if (typeof payload.packageDetails === 'string') {
        try { payload.packageDetails = JSON.parse(payload.packageDetails); } catch { }
      }
      if (typeof payload.dishes === 'string') {
        try { payload.dishes = JSON.parse(payload.dishes); } catch { }
      }

      // Convert booleans and numbers in packageDetails
      if (payload.packageDetails) {
        if (payload.packageDetails.staffIncluded !== undefined) {
          payload.packageDetails.staffIncluded = payload.packageDetails.staffIncluded === 'true' || payload.packageDetails.staffIncluded === true;
        }
        if (payload.packageDetails.pricePerPlate !== undefined) payload.packageDetails.pricePerPlate = Number(payload.packageDetails.pricePerPlate);
        if (payload.packageDetails.minOrderSize !== undefined) payload.packageDetails.minOrderSize = Number(payload.packageDetails.minOrderSize);
        if (payload.packageDetails.maxOrderSize !== undefined) payload.packageDetails.maxOrderSize = Number(payload.packageDetails.maxOrderSize);
      }

      // Convert dish prices
      if (Array.isArray(payload.dishes)) {
        payload.dishes = payload.dishes.map(dish => ({ ...dish, price: Number(dish.price) }));
      }

      const errors = validateCateringPayload(payload);
      if (errors.length) {
        return res.status(400).json({ status: 'error', message: 'Validation error', errors });
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await cateringCollection.add({
        vendorId,
        businessName: payload.businessName,
        phoneNumber: payload.phoneNumber,
        serviceLocation: payload.serviceLocation,
        packageDetails: {
          packageName: payload.packageDetails?.packageName || '',
          foodType: payload.packageDetails?.foodType || 'Veg', // Veg, Non Veg, Mixed
          pricePerPlate: payload.packageDetails?.pricePerPlate || 0,
          minOrderSize: payload.packageDetails?.minOrderSize || 0,
          maxOrderSize: payload.packageDetails?.maxOrderSize || 0,
          staffIncluded: payload.packageDetails?.staffIncluded || false,
        },
        dishes: payload.dishes || [],
        termsAccepted: payload.termsAccepted === 'true' || payload.termsAccepted === true,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      // Update vendor profile with service and onboarding status
      await db.collection('vendors').doc(vendorId).update({
        service: 'Catering',
        is_onboarded: true
      });

      res.status(201).json({ status: 'success', message: 'Catering service created successfully', data: formatCatering(created) });
    } catch (error) {
      console.error('Catering creation failed:', error);
      res.status(500).json({ status: 'error', message: error.message });
    }
  }
);


router.post(
  '/tasting-menu',
  verifyToken,
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const {
        eventName,
        eventDate,
        eventTime,
        eventVenueAddress,
        contactNumber,
        trialMenu
      } = req.body;

      if (!eventName || !eventDate || !eventTime) {
        return res.status(400).json({
          status: 'error',
          message: 'Event Name, Date, and Time are required'
        });
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await upcomingEventsCollection.add({
        vendorId,
        eventName,
        eventDate,
        eventTime,
        eventVenueAddress: eventVenueAddress || '',
        contactNumber: contactNumber || '',
        trialMenu: Array.isArray(trialMenu) ? trialMenu : [],
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();
      res.status(201).json({
        status: 'success',
        message: 'Upcoming event created successfully',
        data: formatUpcomingEvent(created)
      });
    } catch (error) {
      console.error('Upcoming event creation failed:', error);
      res.status(500).json({ status: 'error', message: error.message });
    }
  }
);

// Backwards-compatible alias for old path
router.post('/upcoming-events', verifyToken, async (req, res, next) => {
  req.url = '/tasting-menu';
  next();
});

// 🔹 GET /api/catering/tasting-menu (Get all for vendor)
router.get('/tasting-menu', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await upcomingEventsCollection
      .where('vendorId', '==', vendorId)
      .get();

    const events = snapshot.docs.map(formatUpcomingEvent).filter(Boolean);

    // In-memory sorting as per previous design decision for other list APIs
    events.sort((a, b) => {
      const dateA = a.createdAt ? new Date(a.createdAt) : 0;
      const dateB = b.createdAt ? new Date(b.createdAt) : 0;
      return dateB - dateA;
    });

    res.json({
      status: 'success',
      count: events.length,
      data: events
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// Backwards-compatible alias for old path
router.get('/upcoming-events', verifyToken, async (req, res, next) => {
  req.url = '/tasting-menu';
  next();
});

// 🔹 GET /api/catering (Get all)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await cateringCollection.where('vendorId', '==', vendorId).get();
    const cateringServices = snapshot.docs.map(formatCatering).filter(Boolean);
    res.json({ status: 'success', count: cateringServices.length, data: cateringServices });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// 🔹 GET /api/catering/:id (Get single)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const cateringId = req.params.id;
    const doc = await cateringCollection.doc(cateringId).get();
    if (!doc.exists) return res.status(404).json({ status: 'error', message: 'Catering service not found' });
    if (doc.data().vendorId !== vendorId) return res.status(403).json({ status: 'error', message: 'Access denied' });
    res.json({ status: 'success', data: formatCatering(doc) });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// 🔹 PUT /api/catering/:id (Update)
router.put(
  '/:id',
  verifyToken,
  upload.fields([{ name: 'dishImages', maxCount: 20 }]),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const cateringId = req.params.id;
      const payload = req.body || {};

      const docRef = cateringCollection.doc(cateringId);
      const doc = await docRef.get();
      if (!doc.exists) return res.status(404).json({ status: 'error', message: 'Catering service not found' });
      if (doc.data().vendorId !== vendorId) return res.status(403).json({ status: 'error', message: 'Access denied' });

      // Parse JSON
      if (typeof payload.packageDetails === 'string') {
        try { payload.packageDetails = JSON.parse(payload.packageDetails); } catch { }
      }
      if (typeof payload.dishes === 'string') {
        try { payload.dishes = JSON.parse(payload.dishes); } catch { }
      }

      // Convert data
      if (payload.packageDetails) {
        if (payload.packageDetails.staffIncluded !== undefined) {
          payload.packageDetails.staffIncluded = payload.packageDetails.staffIncluded === 'true' || payload.packageDetails.staffIncluded === true;
        }
        if (payload.packageDetails.pricePerPlate !== undefined) payload.packageDetails.pricePerPlate = Number(payload.packageDetails.pricePerPlate);
        if (payload.packageDetails.minOrderSize !== undefined) payload.packageDetails.minOrderSize = Number(payload.packageDetails.minOrderSize);
        if (payload.packageDetails.maxOrderSize !== undefined) payload.packageDetails.maxOrderSize = Number(payload.packageDetails.maxOrderSize);
      }
      if (Array.isArray(payload.dishes)) {
        payload.dishes = payload.dishes.map(dish => ({ ...dish, price: Number(dish.price) }));
      }

      const errors = validateCateringPayload(payload, { isUpdate: true });
      if (errors.length) return res.status(400).json({ status: 'error', message: 'Validation error', errors });

      const updateData = {
        ...payload,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      await docRef.update(updateData);
      const updatedDoc = await docRef.get();
      res.json({ status: 'success', message: 'Catering service updated successfully', data: formatCatering(updatedDoc) });
    } catch (error) {
      console.error('Catering update failed:', error);
      res.status(500).json({ status: 'error', message: error.message });
    }
  }
);

// 🔹 DELETE /api/catering/:id
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const cateringId = req.params.id;
    const docRef = cateringCollection.doc(cateringId);
    const doc = await docRef.get();
    if (!doc.exists) return res.status(404).json({ status: 'error', message: 'Catering service not found' });
    if (doc.data().vendorId !== vendorId) return res.status(403).json({ status: 'error', message: 'Access denied' });
    await docRef.delete();
    res.json({ status: 'success', message: 'Catering service deleted successfully' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

module.exports = router;

