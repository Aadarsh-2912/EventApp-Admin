const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const venuesCollection = db.collection('venues');

// 🔹 Multer for image uploads (store temporarily in memory)
const upload = multer({ storage: multer.memoryStorage() });

// 🔹 Format Firestore timestamp
const formatTimestamp = (value) => {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  return value;
};

// 🔹 Format Firestore document
const formatVenue = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    venueId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

// 🔹 Validate input payload
const validateVenuePayload = (payload, { isUpdate = false } = {}) => {
  const errors = [];
  const requiredFields = [
    'nameOfVenue',
    'phoneNumber',
    'address',
    'venueSize',
    'venueTiming',
    'accessTimingForCaterersDecorators',
    'eventShouldEndBy',
    'graceTimeAllowed',
    'extraChargesPerHour',
    'typeOfEvent',
    'minGuestCapacity',
    'minGuestCapacityPrice',
    'maxGuestCapacity',
    'maxGuestCapacityPrice',
    'guestArrangement',
    'coolingOptions',
    'brideGroomDiningSetup',
    'kitchenCookingAccess',
    'minDishwasherStaff',
    'maxDishwasherStaff',
    'minWaiterStaff',
    'maxWaiterStaff',
    'waiterDressType',
    'entertainmentMusicRules',
    'amountForDecoratedStage',
    'stageDescription',
    'generatorAvailability',
    'parkingSpace',
    'parkingSpaceDetails'
  ];

  requiredFields.forEach((f) => {
    if (!isUpdate && payload[f] === undefined) errors.push(`${f} is required`);
  });

  // Conditionally require generatorCharge if generator is available
  if (payload.generatorAvailability === true && payload.generatorCharge === undefined) {
    errors.push('generatorCharge is required when generatorAvailability is true');
  }

  // Validate venueTiming enum
  const validVenueTimings = ['Morning', 'Evening'];
  if (payload.venueTiming && !validVenueTimings.includes(payload.venueTiming)) {
    errors.push(`venueTiming must be one of: ${validVenueTimings.join(', ')}`);
  }

  // Validate graceTimeAllowed enum
  const validGraceTimes = ['30 min', '1 hours', '1:30 min'];
  if (payload.graceTimeAllowed && !validGraceTimes.includes(payload.graceTimeAllowed)) {
    errors.push(`graceTimeAllowed must be one of: ${validGraceTimes.join(', ')}`);
  }

  // Validate typeOfEvent array
  const validEventTypes = [
    'Wedding',
    'Bachelor / Bridal Shower',
    'Birthday Party',
    'Engagement',
    'Get Together/ Farmhouse Stay',
    'Corporate Event'
  ];
  if (payload.typeOfEvent) {
    if (!Array.isArray(payload.typeOfEvent)) {
      errors.push('typeOfEvent must be an array');
    } else {
      payload.typeOfEvent.forEach((eventType) => {
        if (!validEventTypes.includes(eventType)) {
          errors.push(`Invalid event type: ${eventType}. Must be one of: ${validEventTypes.join(', ')}`);
        }
      });
    }
  }

  // Validate guestArrangement enum
  const validGuestArrangements = ['Combined seating', 'Separate seating', 'Both (Depending on Customer)'];
  if (payload.guestArrangement && !validGuestArrangements.includes(payload.guestArrangement)) {
    errors.push(`guestArrangement must be one of: ${validGuestArrangements.join(', ')}`);
  }

  // Validate coolingOptions enum
  const validCoolingOptions = ['Centralized AC', 'Normal AC (Split / Window)', 'No AC Just Fans'];
  if (payload.coolingOptions && !validCoolingOptions.includes(payload.coolingOptions)) {
    errors.push(`coolingOptions must be one of: ${validCoolingOptions.join(', ')}`);
  }

  // Validate brideGroomDiningSetup enum
  const validDiningSetups = ['First Round', 'Last Round', 'Customer can choose'];
  if (payload.brideGroomDiningSetup && !validDiningSetups.includes(payload.brideGroomDiningSetup)) {
    errors.push(`brideGroomDiningSetup must be one of: ${validDiningSetups.join(', ')}`);
  }

  // Validate kitchenCookingAccess boolean
  if (payload.kitchenCookingAccess !== undefined && typeof payload.kitchenCookingAccess !== 'boolean') {
    errors.push('kitchenCookingAccess must be boolean');
  }

  // Validate waiterDressType enum
  const validWaiterDressTypes = ['Formal (Suit & Tie)', 'Regular Indian Clothes (Daily wear)'];
  if (payload.waiterDressType && !validWaiterDressTypes.includes(payload.waiterDressType)) {
    errors.push(`waiterDressType must be one of: ${validWaiterDressTypes.join(', ')}`);
  }

  // Validate entertainmentMusicRules array
  const validMusicRules = [
    'Band / Marfa',
    'Live DJ',
    'Orchestra',
    'Loud Music (Outdoor)',
    'Loud Music (Indoor)',
    'None Allowed'
  ];
  if (payload.entertainmentMusicRules) {
    if (!Array.isArray(payload.entertainmentMusicRules)) {
      errors.push('entertainmentMusicRules must be an array of strings');
    } else {
      payload.entertainmentMusicRules.forEach((rule) => {
        if (!validMusicRules.includes(rule)) {
          errors.push(`Invalid music rule: ${rule}. Must be one of: ${validMusicRules.join(', ')}`);
        }
      });
    }
  }

  // Validate generatorAvailability boolean
  if (payload.generatorAvailability !== undefined && typeof payload.generatorAvailability !== 'boolean') {
    errors.push('generatorAvailability must be boolean');
  }

  // Validate generatorCharge enum (only if generator is available)
  if (payload.generatorAvailability === true) {
    const validGeneratorCharges = ['Included in the price', 'Extra charge'];
    if (payload.generatorCharge && !validGeneratorCharges.includes(payload.generatorCharge)) {
      errors.push(`generatorCharge must be one of: ${validGeneratorCharges.join(', ')}`);
    }
  }

  // Validate parkingSpace enum
  const validParkingSpaces = [
    'No',
    'Small (Up to 50 Vehicles)',
    'Medium (Up to 100 Vehicles)',
    'Large (Up to 200 Vehicles)'
  ];
  if (payload.parkingSpace && !validParkingSpaces.includes(payload.parkingSpace)) {
    errors.push(`parkingSpace must be one of: ${validParkingSpaces.join(', ')}`);
  }

  // Validate numeric fields
  if (payload.minGuestCapacity !== undefined && isNaN(Number(payload.minGuestCapacity))) {
    errors.push('minGuestCapacity must be a number');
  }
  if (payload.maxGuestCapacity !== undefined && isNaN(Number(payload.maxGuestCapacity))) {
    errors.push('maxGuestCapacity must be a number');
  }
  if (payload.minGuestCapacityPrice !== undefined && isNaN(Number(payload.minGuestCapacityPrice))) {
    errors.push('minGuestCapacityPrice must be a number');
  }
  if (payload.maxGuestCapacityPrice !== undefined && isNaN(Number(payload.maxGuestCapacityPrice))) {
    errors.push('maxGuestCapacityPrice must be a number');
  }
  if (payload.extraChargesPerHour !== undefined && isNaN(Number(payload.extraChargesPerHour))) {
    errors.push('extraChargesPerHour must be a number');
  }
  if (payload.amountForDecoratedStage !== undefined && isNaN(Number(payload.amountForDecoratedStage))) {
    errors.push('amountForDecoratedStage must be a number');
  }
  if (payload.minDishwasherStaff !== undefined && isNaN(Number(payload.minDishwasherStaff))) {
    errors.push('minDishwasherStaff must be a number');
  }
  if (payload.maxDishwasherStaff !== undefined && isNaN(Number(payload.maxDishwasherStaff))) {
    errors.push('maxDishwasherStaff must be a number');
  }
  if (payload.minWaiterStaff !== undefined && isNaN(Number(payload.minWaiterStaff))) {
    errors.push('minWaiterStaff must be a number');
  }
  if (payload.maxWaiterStaff !== undefined && isNaN(Number(payload.maxWaiterStaff))) {
    errors.push('maxWaiterStaff must be a number');
  }

  // Validate minGuestCapacity < maxGuestCapacity
  if (
    payload.minGuestCapacity !== undefined &&
    payload.maxGuestCapacity !== undefined &&
    Number(payload.minGuestCapacity) >= Number(payload.maxGuestCapacity)
  ) {
    errors.push('minGuestCapacity must be less than maxGuestCapacity');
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

// 🔹 POST /api/venues (Create Venue)
router.post(
  '/',
  verifyToken,
  upload.fields([
    { name: 'stageImages', maxCount: 5 },
    { name: 'decoratedStageImages', maxCount: 5 },
  ]),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Parse arrays correctly
      if (typeof payload.typeOfEvent === 'string') {
        try {
          payload.typeOfEvent = JSON.parse(payload.typeOfEvent);
        } catch {
          payload.typeOfEvent = [payload.typeOfEvent];
        }
      }

      if (typeof payload.entertainmentMusicRules === 'string') {
        try {
          payload.entertainmentMusicRules = JSON.parse(payload.entertainmentMusicRules);
        } catch {
          payload.entertainmentMusicRules = [payload.entertainmentMusicRules];
        }
      }

      // Convert string booleans to actual booleans
      payload.kitchenCookingAccess = payload.kitchenCookingAccess === 'true' || payload.kitchenCookingAccess === true;
      payload.generatorAvailability = payload.generatorAvailability === 'true' || payload.generatorAvailability === true;

      // Convert numeric strings to numbers
      if (payload.minGuestCapacity !== undefined) {
        payload.minGuestCapacity = Number(payload.minGuestCapacity);
      }
      if (payload.maxGuestCapacity !== undefined) {
        payload.maxGuestCapacity = Number(payload.maxGuestCapacity);
      }
      if (payload.minGuestCapacityPrice !== undefined) {
        payload.minGuestCapacityPrice = Number(payload.minGuestCapacityPrice);
      }
      if (payload.maxGuestCapacityPrice !== undefined) {
        payload.maxGuestCapacityPrice = Number(payload.maxGuestCapacityPrice);
      }
      if (payload.extraChargesPerHour !== undefined) {
        payload.extraChargesPerHour = Number(payload.extraChargesPerHour);
      }
      if (payload.amountForDecoratedStage !== undefined) {
        payload.amountForDecoratedStage = Number(payload.amountForDecoratedStage);
      }
      if (payload.minDishwasherStaff !== undefined) {
        payload.minDishwasherStaff = Number(payload.minDishwasherStaff);
      }
      if (payload.maxDishwasherStaff !== undefined) {
        payload.maxDishwasherStaff = Number(payload.maxDishwasherStaff);
      }
      if (payload.minWaiterStaff !== undefined) {
        payload.minWaiterStaff = Number(payload.minWaiterStaff);
      }
      if (payload.maxWaiterStaff !== undefined) {
        payload.maxWaiterStaff = Number(payload.maxWaiterStaff);
      }

      const errors = validateVenuePayload(payload);
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Upload images to Firebase Storage
      const stageImages = req.files.stageImages
        ? await Promise.all(
          req.files.stageImages.map((f) => uploadToFirebase(f.buffer, f.originalname, 'venues/stages'))
        )
        : [];

      const decoratedStageImages = req.files.decoratedStageImages
        ? await Promise.all(
          req.files.decoratedStageImages.map((f) =>
            uploadToFirebase(f.buffer, f.originalname, 'venues/decorated_stages')
          )
        )
        : [];

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await venuesCollection.add({
        vendorId,
        ...payload,
        stageImages,
        decoratedStageImages,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      // Update vendor profile with service and onboarding status
      await db.collection('vendors').doc(vendorId).update({
        service: 'Venue',
        is_onboarded: true
      });

      res.status(201).json({
        status: 'success',
        message: 'Venue created successfully',
        data: formatVenue(created),
      });
    } catch (error) {
      console.error('Venue creation failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 GET /api/venues (Get all venues by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await venuesCollection.where('vendorId', '==', vendorId).get();
    const venues = snapshot.docs.map(formatVenue).filter(Boolean);

    res.json({
      status: 'success',
      count: venues.length,
      data: venues,
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/venues/:id (Get single venue by ID)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const venueId = req.params.id;

    const doc = await venuesCollection.doc(venueId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Venue not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This venue belongs to another vendor.',
      });
    }

    res.json({
      status: 'success',
      data: formatVenue(doc),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 PUT /api/venues/:id (Update Venue)
router.put(
  '/:id',
  verifyToken,
  upload.fields([
    { name: 'stageImages', maxCount: 5 },
    { name: 'decoratedStageImages', maxCount: 5 },
  ]),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const venueId = req.params.id;
      const payload = req.body || {};

      const docRef = venuesCollection.doc(venueId);
      const doc = await docRef.get();

      if (!doc.exists) {
        return res.status(404).json({
          status: 'error',
          message: 'Venue not found',
        });
      }

      const existingData = doc.data();
      if (existingData.vendorId !== vendorId) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied',
        });
      }

      // Parse arrays correctly
      if (typeof payload.typeOfEvent === 'string') {
        try {
          payload.typeOfEvent = JSON.parse(payload.typeOfEvent);
        } catch {
          payload.typeOfEvent = [payload.typeOfEvent];
        }
      }

      if (typeof payload.entertainmentMusicRules === 'string') {
        try {
          payload.entertainmentMusicRules = JSON.parse(payload.entertainmentMusicRules);
        } catch {
          payload.entertainmentMusicRules = [payload.entertainmentMusicRules];
        }
      }

      // Convert booleans and numbers (similar to POST)
      if (payload.kitchenCookingAccess !== undefined) payload.kitchenCookingAccess = payload.kitchenCookingAccess === 'true' || payload.kitchenCookingAccess === true;
      if (payload.generatorAvailability !== undefined) payload.generatorAvailability = payload.generatorAvailability === 'true' || payload.generatorAvailability === true;

      const numericFields = ['minGuestCapacity', 'maxGuestCapacity', 'minGuestCapacityPrice', 'maxGuestCapacityPrice', 'extraChargesPerHour', 'amountForDecoratedStage', 'minDishwasherStaff', 'maxDishwasherStaff', 'minWaiterStaff', 'maxWaiterStaff'];
      numericFields.forEach(field => {
        if (payload[field] !== undefined) payload[field] = Number(payload[field]);
      });

      const errors = validateVenuePayload(payload, { isUpdate: true });
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Upload new images to Firebase Storage
      let stageImages = existingData.stageImages || [];
      if (req.files.stageImages) {
        const newImages = await Promise.all(
          req.files.stageImages.map((f) => uploadToFirebase(f.buffer, f.originalname, 'venues/stages'))
        );
        stageImages = [...stageImages, ...newImages];
      }

      let decoratedStageImages = existingData.decoratedStageImages || [];
      if (req.files.decoratedStageImages) {
        const newImages = await Promise.all(
          req.files.decoratedStageImages.map((f) =>
            uploadToFirebase(f.buffer, f.originalname, 'venues/decorated_stages')
          )
        );
        decoratedStageImages = [...decoratedStageImages, ...newImages];
      }

      const updateData = {
        ...payload,
        stageImages,
        decoratedStageImages,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      await docRef.update(updateData);
      const updatedDoc = await docRef.get();

      res.json({
        status: 'success',
        message: 'Venue updated successfully',
        data: formatVenue(updatedDoc),
      });
    } catch (error) {
      console.error('Venue update failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 DELETE /api/venues/:id (Delete Venue)
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const venueId = req.params.id;

    const docRef = venuesCollection.doc(venueId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Venue not found',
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
      message: 'Venue deleted successfully',
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

module.exports = router;
