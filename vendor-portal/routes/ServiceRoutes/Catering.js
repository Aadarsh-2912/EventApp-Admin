const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const cateringCollection = db.collection('catering');

// 🔹 Multer for image uploads (store temporarily in memory)
const upload = multer({ storage: multer.memoryStorage() });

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

// 🔹 Validate input payload
const validateCateringPayload = (payload, { isUpdate = false } = {}) => {
  const errors = [];
  const requiredFields = [
    'businessName',
    'phoneNumber',
    'serviceLocation',
    'packageName',
    'typeOfPackage',
    'pricePerPlate',
    'minOrderSize',
    'maxOrderSize',
    'staffIncluded',
  ];

  requiredFields.forEach((f) => {
    if (!isUpdate && payload[f] === undefined) errors.push(`${f} is required`);
  });

  // Validate typeOfPackage enum
  const validPackageTypes = ['Veg', 'Non Veg', 'Mixed'];
  if (payload.typeOfPackage && !validPackageTypes.includes(payload.typeOfPackage)) {
    errors.push(`typeOfPackage must be one of: ${validPackageTypes.join(', ')}`);
  }

  // Validate staffIncluded boolean
  if (payload.staffIncluded !== undefined && typeof payload.staffIncluded !== 'boolean') {
    errors.push('staffIncluded must be boolean');
  }

  // Validate pricePerPlate is a number
  if (payload.pricePerPlate !== undefined && isNaN(Number(payload.pricePerPlate))) {
    errors.push('pricePerPlate must be a number');
  }

  // Validate order sizes are numbers
  if (payload.minOrderSize !== undefined && isNaN(Number(payload.minOrderSize))) {
    errors.push('minOrderSize must be a number');
  }
  if (payload.maxOrderSize !== undefined && isNaN(Number(payload.maxOrderSize))) {
    errors.push('maxOrderSize must be a number');
  }

  // Validate minOrderSize < maxOrderSize
  if (
    payload.minOrderSize !== undefined &&
    payload.maxOrderSize !== undefined &&
    Number(payload.minOrderSize) >= Number(payload.maxOrderSize)
  ) {
    errors.push('minOrderSize must be less than maxOrderSize');
  }

  // Validate dishes array
  if (payload.dishes !== undefined) {
    if (!Array.isArray(payload.dishes)) {
      errors.push('dishes must be an array');
    } else if (payload.dishes.length === 0) {
      errors.push('At least one dish is required');
    } else {
      // Validate each dish
      payload.dishes.forEach((dish, index) => {
        const dishRequiredFields = ['dishName', 'dishType', 'cuisineType', 'dishCategory', 'price'];
        dishRequiredFields.forEach((field) => {
          if (dish[field] === undefined) {
            errors.push(`dishes[${index}].${field} is required`);
          }
        });

        // Validate dishType enum
        const validDishTypes = ['Veg', 'Non Veg'];
        if (dish.dishType && !validDishTypes.includes(dish.dishType)) {
          errors.push(`dishes[${index}].dishType must be one of: ${validDishTypes.join(', ')}`);
        }

        // Validate price is a number
        if (dish.price !== undefined && isNaN(Number(dish.price))) {
          errors.push(`dishes[${index}].price must be a number`);
        }
      });
    }
  } else if (!isUpdate) {
    errors.push('dishes is required');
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
  upload.fields([
    { name: 'dishImages', maxCount: 10 },
  ]),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Parse dishes array if it's a string
      if (typeof payload.dishes === 'string') {
        try {
          payload.dishes = JSON.parse(payload.dishes);
        } catch {
          return res.status(400).json({
            status: 'error',
            message: 'Invalid dishes JSON format',
          });
        }
      }

      // Convert string booleans to actual booleans
      if (payload.staffIncluded !== undefined) {
        payload.staffIncluded = payload.staffIncluded === 'true' || payload.staffIncluded === true;
      }

      // Convert numeric strings to numbers
      if (payload.pricePerPlate !== undefined) {
        payload.pricePerPlate = Number(payload.pricePerPlate);
      }
      if (payload.minOrderSize !== undefined) {
        payload.minOrderSize = Number(payload.minOrderSize);
      }
      if (payload.maxOrderSize !== undefined) {
        payload.maxOrderSize = Number(payload.maxOrderSize);
      }

      // Convert dish prices to numbers
      if (Array.isArray(payload.dishes)) {
        payload.dishes = payload.dishes.map((dish) => ({
          ...dish,
          price: Number(dish.price),
        }));
      }

      const errors = validateCateringPayload(payload);
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Upload dish images to Firebase Storage (if provided)
      const dishImages = req.files.dishImages
        ? await Promise.all(
          req.files.dishImages.map((f) => uploadToFirebase(f.buffer, f.originalname, 'catering/dishes'))
        )
        : [];

      // Attach images to dishes if count matches (optional feature)
      // If you want to map specific images to specific dishes, you'd need additional logic
      // For now, we'll store all dish images as a general array
      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await cateringCollection.add({
        vendorId,
        businessName: payload.businessName,
        phoneNumber: payload.phoneNumber,
        serviceLocation: payload.serviceLocation,
        packageName: payload.packageName,
        typeOfPackage: payload.typeOfPackage,
        pricePerPlate: payload.pricePerPlate,
        minOrderSize: payload.minOrderSize,
        maxOrderSize: payload.maxOrderSize,
        staffIncluded: payload.staffIncluded,
        dishes: payload.dishes,
        dishImages: dishImages,
        termsAccepted: payload.termsAccepted === 'true' || payload.termsAccepted === true,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      res.status(201).json({
        status: 'success',
        message: 'Catering service created successfully',
        data: formatCatering(created),
      });
    } catch (error) {
      console.error('Catering service creation failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 GET /api/catering (Get all catering services by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await cateringCollection.where('vendorId', '==', vendorId).get();
    const cateringServices = snapshot.docs.map(formatCatering).filter(Boolean);

    res.json({
      status: 'success',
      count: cateringServices.length,
      data: cateringServices,
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/catering/:id (Get single catering service by ID)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const cateringId = req.params.id;

    const doc = await cateringCollection.doc(cateringId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Catering service not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This catering service belongs to another vendor.',
      });
    }

    res.json({
      status: 'success',
      data: formatCatering(doc),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 PUT /api/catering/:id (Update Catering Service)
router.put(
  '/:id',
  verifyToken,
  upload.fields([
    { name: 'dishImages', maxCount: 10 },
  ]),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const cateringId = req.params.id;
      const payload = req.body || {};

      const docRef = cateringCollection.doc(cateringId);
      const doc = await docRef.get();

      if (!doc.exists) {
        return res.status(404).json({
          status: 'error',
          message: 'Catering service not found',
        });
      }

      const existingData = doc.data();
      if (existingData.vendorId !== vendorId) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied',
        });
      }

      // Parse dishes array if it's a string
      if (typeof payload.dishes === 'string') {
        try {
          payload.dishes = JSON.parse(payload.dishes);
        } catch {
          return res.status(400).json({
            status: 'error',
            message: 'Invalid dishes JSON format',
          });
        }
      }

      // Convert booleans
      if (payload.staffIncluded !== undefined) payload.staffIncluded = payload.staffIncluded === 'true' || payload.staffIncluded === true;
      if (payload.termsAccepted !== undefined) payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      // Convert numbers
      if (payload.pricePerPlate !== undefined) payload.pricePerPlate = Number(payload.pricePerPlate);
      if (payload.minOrderSize !== undefined) payload.minOrderSize = Number(payload.minOrderSize);
      if (payload.maxOrderSize !== undefined) payload.maxOrderSize = Number(payload.maxOrderSize);

      // Convert dish prices
      if (Array.isArray(payload.dishes)) {
        payload.dishes = payload.dishes.map((dish) => ({
          ...dish,
          price: Number(dish.price),
        }));
      }

      const errors = validateCateringPayload(payload, { isUpdate: true });
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Handle dishImages: client can send 'dishImages' as JSON (urls) to keep/replace, 
      // AND/OR upload new files.
      let dishImages = existingData.dishImages || [];

      // If client provided a list of images to keep (URL strings)
      if (payload.dishImages !== undefined) {
        if (typeof payload.dishImages === 'string') {
          try { payload.dishImages = JSON.parse(payload.dishImages); } catch { }
        }
        if (Array.isArray(payload.dishImages)) {
          dishImages = payload.dishImages;
        }
      }

      // Upload new files and append
      if (req.files && req.files.dishImages) {
        const newImages = await Promise.all(
          req.files.dishImages.map((f) => uploadToFirebase(f.buffer, f.originalname, 'catering/dishes'))
        );
        dishImages = [...dishImages, ...newImages];
      }

      const updateData = {
        ...payload,
        dishImages,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      await docRef.update(updateData);
      const updatedDoc = await docRef.get();

      res.json({
        status: 'success',
        message: 'Catering service updated successfully',
        data: formatCatering(updatedDoc),
      });
    } catch (error) {
      console.error('Catering update failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 DELETE /api/catering/:id (Delete Catering Service)
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const cateringId = req.params.id;

    const docRef = cateringCollection.doc(cateringId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Catering service not found',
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
      message: 'Catering service deleted successfully',
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

module.exports = router;

