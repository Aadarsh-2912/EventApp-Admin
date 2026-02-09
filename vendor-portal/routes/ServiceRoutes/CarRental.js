const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const carRentalCollection = db.collection('carRental');

// 🔹 Multer for media uploads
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
const formatCarRental = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    carRentalId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

// 🔹 Predefined car brands
const PREDEFINED_CAR_BRANDS = [
  'Toyota',
  'Honda',
  'Ford',
  'BMW',
  'Mercedes-Benz',
  'Audi',
  'Volkswagen',
  'Hyundai',
  'Maruti Suzuki',
  'Tata',
  'Mahindra',
  'Lamborghini',
  'Ferrari',
  'Porsche',
  'Jaguar',
  'Other'
];

// 🔹 Predefined car categories
const PREDEFINED_CAR_CATEGORIES = [
  'Sedan',
  'SUV',
  'Hatchback',
  'Coupe',
  'Convertible',
  'Luxury',
  'Sports Car',
  'Van',
  'Minivan',
  'Pickup Truck',
  'Other'
];

// 🔹 Validate input payload
const validateCarRentalPayload = (payload, { isUpdate = false } = {}) => {
  const errors = [];
  const requiredFields = [
    'businessName',
    'phoneNumber',
    'serviceLocation',
    'cars',
  ];

  requiredFields.forEach((f) => {
    if (!isUpdate && payload[f] === undefined) errors.push(`${f} is required`);
  });

  // Validate cars array
  if (payload.cars !== undefined) {
    if (!Array.isArray(payload.cars)) {
      errors.push('cars must be an array');
    } else if (payload.cars.length === 0) {
      errors.push('At least one car is required');
    } else {
      // Validate each car
      payload.cars.forEach((car, index) => {
        if (!car.brandName || typeof car.brandName !== 'string') {
          errors.push(`cars[${index}].brandName is required and must be a string`);
        }
        if (!car.modelName || typeof car.modelName !== 'string') {
          errors.push(`cars[${index}].modelName is required and must be a string`);
        }
        if (!car.carCategory || typeof car.carCategory !== 'string') {
          errors.push(`cars[${index}].carCategory is required and must be a string`);
        }
        if (car.yearOfManufacture === undefined || isNaN(Number(car.yearOfManufacture))) {
          errors.push(`cars[${index}].yearOfManufacture is required and must be a number`);
        }
        if (car.chargesPerHour === undefined || isNaN(Number(car.chargesPerHour))) {
          errors.push(`cars[${index}].chargesPerHour is required and must be a number`);
        }
        if (Number(car.chargesPerHour) < 0) {
          errors.push(`cars[${index}].chargesPerHour must be a positive number`);
        }
        if (car.extraChargesPerHour !== undefined && isNaN(Number(car.extraChargesPerHour))) {
          errors.push(`cars[${index}].extraChargesPerHour must be a number`);
        }
        if (car.extraChargesPerHour !== undefined && Number(car.extraChargesPerHour) < 0) {
          errors.push(`cars[${index}].extraChargesPerHour must be a positive number`);
        }
        // Validate year is reasonable (1900 to current year + 1)
        const currentYear = new Date().getFullYear();
        if (car.yearOfManufacture < 1900 || car.yearOfManufacture > currentYear + 1) {
          errors.push(`cars[${index}].yearOfManufacture must be between 1900 and ${currentYear + 1}`);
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

// 🔹 POST /api/car-rental (Create Car Rental Service)
router.post(
  '/',
  verifyToken,
  upload.any(), // Associate files with cars via fieldnames like cars[0].media
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Parse cars array if it's a string
      if (typeof payload.cars === 'string') {
        try {
          payload.cars = JSON.parse(payload.cars);
        } catch {
          return res.status(400).json({
            status: 'error',
            message: 'Invalid cars JSON format',
          });
        }
      }

      // Convert termsAccepted to boolean
      payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

      // Convert numeric fields for each car
      if (Array.isArray(payload.cars)) {
        payload.cars = payload.cars.map(car => ({
          brandName: car.brandName,
          modelName: car.modelName,
          carCategory: car.carCategory,
          yearOfManufacture: Number(car.yearOfManufacture),
          chargesPerHour: Number(car.chargesPerHour),
          extraChargesPerHour: car.extraChargesPerHour !== undefined ? Number(car.extraChargesPerHour) : 0,
          media: car.media || [], // Will be populated from uploaded files
        }));
      }

      const errors = validateCarRentalPayload(payload);
      if (errors.length) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation error',
          errors,
        });
      }

      // Upload images and associate them with cars
      const imageFiles = req.files || [];
      const carImageMap = {}; // Map to store images for each car

      for (const file of imageFiles) {
        // Try to find index from fieldname: cars[0].media or carImages_0
        const match = file.fieldname.match(/cars\[(\d+)\]/) || file.fieldname.match(/carImages_(\d+)/) || file.fieldname.match(/carImages\[(\d+)\]/);
        const carIndex = match ? parseInt(match[1]) : 0;

        if (!carImageMap[carIndex]) {
          carImageMap[carIndex] = [];
        }

        const fileType = getFileType(file.mimetype);
        const imageUrl = await uploadMediaToFirebase(
          file.buffer,
          file.originalname,
          `carRental/cars/${carIndex}`,
          file.mimetype
        );

        carImageMap[carIndex].push({
          url: imageUrl,
          type: fileType,
          tagService: 'Car Image',
          description: '',
          filename: file.originalname,
          mimetype: file.mimetype,
        });
      }

      // Upload images and associate them with cars
      for (let i = 0; i < imageFiles.length; i++) {
        const file = imageFiles[i];
        const metadata = carImageMetadata[i] || {};
        const carIndex = metadata.carIndex !== undefined ? metadata.carIndex : 0;

        if (!carImageMap[carIndex]) {
          carImageMap[carIndex] = [];
        }

        const fileType = getFileType(file.mimetype);
        const imageUrl = await uploadMediaToFirebase(
          file.buffer,
          file.originalname,
          `carRental/cars/${carIndex}`,
          file.mimetype
        );

        carImageMap[carIndex].push({
          url: imageUrl,
          type: fileType,
          tagService: 'Car Image',
          description: '',
          filename: file.originalname,
          mimetype: file.mimetype,
        });
      }

      // Assign media to cars
      payload.cars.forEach((car, index) => {
        if (carImageMap[index] && carImageMap[index].length > 0) {
          car.media = [...(car.media || []), ...carImageMap[index]];
        } else if (!car.media) {
          car.media = [];
        }
      });

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await carRentalCollection.add({
        vendorId,
        businessName: payload.businessName,
        phoneNumber: payload.phoneNumber,
        serviceLocation: payload.serviceLocation,
        cars: payload.cars,
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      // Update vendor profile with service and onboarding status
      await db.collection('vendors').doc(vendorId).update({
        service: 'CarRental',
        is_onboarded: true
      });

      res.status(201).json({
        status: 'success',
        message: 'Car rental service created successfully',
        data: formatCarRental(created),
      });
    } catch (error) {
      console.error('Car rental service creation failed:', error);
      res.status(500).json({
        status: 'error',
        message: error.message,
      });
    }
  }
);

// 🔹 GET /api/car-rental (Get all car rental services by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await carRentalCollection.where('vendorId', '==', vendorId).get();
    const carRentalServices = snapshot.docs.map(formatCarRental).filter(Boolean);

    res.json({
      status: 'success',
      count: carRentalServices.length,
      data: carRentalServices,
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/car-rental/:id (Get single car rental service by ID)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const carRentalId = req.params.id;

    const doc = await carRentalCollection.doc(carRentalId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Car rental service not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This car rental service belongs to another vendor.',
      });
    }

    res.json({
      status: 'success',
      data: formatCarRental(doc),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 PUT /api/car-rental/:id/cars/:carIndex (Update a specific car)
router.put('/:id/cars/:carIndex', verifyToken, upload.any(), async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const carRentalId = req.params.id;
    const carIndex = parseInt(req.params.carIndex);

    const doc = await carRentalCollection.doc(carRentalId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Car rental service not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This car rental service belongs to another vendor.',
      });
    }

    if (!data.cars || carIndex < 0 || carIndex >= data.cars.length) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid car index',
      });
    }

    const payload = req.body || {};
    const updatedCar = { ...data.cars[carIndex] };

    // Update car fields
    if (payload.brandName !== undefined) updatedCar.brandName = payload.brandName;
    if (payload.modelName !== undefined) updatedCar.modelName = payload.modelName;
    if (payload.carCategory !== undefined) updatedCar.carCategory = payload.carCategory;
    if (payload.yearOfManufacture !== undefined) updatedCar.yearOfManufacture = Number(payload.yearOfManufacture);
    if (payload.chargesPerHour !== undefined) updatedCar.chargesPerHour = Number(payload.chargesPerHour);
    if (payload.extraChargesPerHour !== undefined) updatedCar.extraChargesPerHour = Number(payload.extraChargesPerHour);

    // Upload new images if provided
    const imageFiles = req.files || [];
    if (imageFiles.length > 0) {
      const newMedia = [];
      for (const file of imageFiles) {
        const fileType = getFileType(file.mimetype);
        const imageUrl = await uploadMediaToFirebase(
          file.buffer,
          file.originalname,
          `carRental/cars/${carIndex}`,
          file.mimetype
        );
        newMedia.push({
          url: imageUrl,
          type: fileType,
          tagService: 'Car Image',
          description: '',
          filename: file.originalname,
          mimetype: file.mimetype,
        });
      }
      updatedCar.media = [...(updatedCar.media || []), ...newMedia];
    }

    data.cars[carIndex] = updatedCar;

    await carRentalCollection.doc(carRentalId).update({
      cars: data.cars,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const updated = await carRentalCollection.doc(carRentalId).get();

    res.json({
      status: 'success',
      message: 'Car updated successfully',
      data: formatCarRental(updated),
    });
  } catch (error) {
    console.error('Car update failed:', error);
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 DELETE /api/car-rental/:id/cars/:carIndex (Delete a specific car)
router.delete('/:id/cars/:carIndex', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const carRentalId = req.params.id;
    const carIndex = parseInt(req.params.carIndex);

    const doc = await carRentalCollection.doc(carRentalId).get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Car rental service not found',
      });
    }

    const data = doc.data();
    if (data.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. This car rental service belongs to another vendor.',
      });
    }

    if (!data.cars || carIndex < 0 || carIndex >= data.cars.length) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid car index',
      });
    }

    // Remove the car from the array
    data.cars.splice(carIndex, 1);

    await carRentalCollection.doc(carRentalId).update({
      cars: data.cars,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    res.json({
      status: 'success',
      message: 'Car deleted successfully',
    });
  } catch (error) {
    console.error('Car deletion failed:', error);
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 GET /api/car-rental/brands/predefined (Get predefined car brands)
router.get('/brands/predefined', (req, res) => {
  res.json({
    status: 'success',
    data: PREDEFINED_CAR_BRANDS,
  });
});

// 🔹 GET /api/car-rental/categories/predefined (Get predefined car categories)
router.get('/categories/predefined', (req, res) => {
  res.json({
    status: 'success',
    data: PREDEFINED_CAR_CATEGORIES,
  });
});

// 🔹 PUT /api/car-rental/:id (Update Car Rental Service - General Info)
router.put('/:id', verifyToken, upload.none(), async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const carRentalId = req.params.id;
    const payload = req.body || {};

    const docRef = carRentalCollection.doc(carRentalId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Car rental service not found',
      });
    }

    const existingData = doc.data();
    if (existingData.vendorId !== vendorId) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied',
      });
    }

    if (payload.termsAccepted !== undefined) payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;

    // Note: This general PUT typically updates business info, NOT the cars array heavily, 
    // unless you implement complex logic. For specific car updates, use PUT /:id/cars/:index
    // We will validate payload with isUpdate: true.

    // Attempting to update 'cars' array via this endpoint is restricted for simplicity 
    // unless payload.cars is NOT provided (just updating other fields). 
    // If you want to update 'cars' here, you'd need to handle images again.
    // For now, we allow updating text fields.

    const errors = validateCarRentalPayload(payload, { isUpdate: true });
    // Filter out 'cars' error if cars is missing since it's optional in update
    const filteredErrors = errors.filter(e => !e.includes('cars'));

    if (filteredErrors.length) {
      return res.status(400).json({
        status: 'error',
        message: 'Validation error',
        errors: filteredErrors,
      });
    }

    const updateData = {
      ...payload,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    // Protect cars array from being wiped if not intended
    if (!payload.cars) {
      delete updateData.cars;
    } else {
      // If cars provided, ensure we validate/process structure? 
      // For safety, let's IGNORE 'cars' in this general update and force usage of specific car endpoints,
      // OR simply error if they try to update cars here without using the specific endpoint.
      // Or better: update business details only.
      delete updateData.cars;
    }

    await docRef.update(updateData);
    const updatedDoc = await docRef.get();

    res.json({
      status: 'success',
      message: 'Car rental service General Info updated successfully',
      data: formatCarRental(updatedDoc),
    });
  } catch (error) {
    console.error('Car rental update failed:', error);
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

// 🔹 DELETE /api/car-rental/:id (Delete Car Rental Service)
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const carRentalId = req.params.id;

    const docRef = carRentalCollection.doc(carRentalId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({
        status: 'error',
        message: 'Car rental service not found',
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
      message: 'Car rental service deleted successfully',
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

module.exports = router;

