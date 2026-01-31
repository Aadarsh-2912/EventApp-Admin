const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const router = express.Router();

const admin = getAdmin();
const db = getFirestore();

// Helper to get storage bucket (lazy initialization)
const getStorageBucket = () => {
  return admin.storage().bucket();
};

// Multer setup for file uploads (in-memory)
const upload = multer({ storage: multer.memoryStorage() });

// Helper: format Firestore timestamps
const formatTimestamp = (value) => (value?.toDate ? value.toDate().toISOString() : value);

// Helper: format Firestore doc
const formatCard = (doc) => {
  if (!doc.exists) return null;
  const data = doc.data();
  return {
    cardId: doc.id,
    ...data,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
};

// ✅ Create new Invitation Card (auto vendorId + image upload)
router.post('/', verifyToken, upload.array('showcaseImages', 5), async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const files = req.files;
    const payload = req.body;

    if ((!files || files.length === 0) && process.env.TEST_SKIP_FILE_UPLOADS !== 'true') {
      return res.status(400).json({ status: 'error', message: 'At least one image is required' });
    }

    // Upload all files to Firebase Storage
    const storage = getStorageBucket();
    const imageUrls = [];
    for (const file of files) {
      const fileName = `invitationCards/${vendorId}/${crypto.randomUUID()}_${file.originalname}`;
      const fileUpload = storage.file(fileName);

      await fileUpload.save(file.buffer, {
        metadata: { contentType: file.mimetype },
      });

      // Generate public URL
      const [url] = await fileUpload.getSignedUrl({
        action: 'read',
        expires: '03-01-2035',
      });

      imageUrls.push(url);
    }

    // Build Firestore document
    const timestamp = admin.firestore.FieldValue.serverTimestamp();
    const cardData = {
      vendorId,
      productTitle: payload.productTitle,
      eventType: payload.eventType,
      religion: payload.religion,
      cardType: payload.cardType,
      printingStyle: payload.printingStyle,
      cardMaterial: payload.cardMaterial,
      description: payload.description,
      minimumOrderQuantity: Number(payload.minimumOrderQuantity),
      deliveryTimeframe: payload.deliveryTimeframe,
      includesRSVPCard: payload.includesRSVPCard === 'true',
      pricePerCard: Number(payload.pricePerCard),
      showcaseImages: imageUrls,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    const docRef = await db.collection('invitationCards').add(cardData);
    const created = await docRef.get();

    res.status(201).json({
      status: 'success',
      message: 'Invitation card created successfully',
      data: formatCard(created),
    });
  } catch (error) {
    console.error('❌ Error creating invitation card:', error);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// ✅ Get all cards for current vendor
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await db.collection('invitationCards').where('vendorId', '==', vendorId).get();
    const cards = snapshot.docs.map(formatCard).filter(Boolean);

    res.json({ status: 'success', count: cards.length, data: cards });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// ✅ Update Invitation Card
router.put('/:id', verifyToken, upload.array('showcaseImages', 5), async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const cardId = req.params.id;
    const payload = req.body;
    const files = req.files || [];

    const docRef = db.collection('invitationCards').doc(cardId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({ status: 'error', message: 'Invitation card not found' });
    }

    if (doc.data().vendorId !== vendorId) {
      return res.status(403).json({ status: 'error', message: 'Access denied' });
    }

    // Handle string/number conversions
    const updateData = { ...payload };
    delete updateData.showcaseImages; // Handle images separately

    if (payload.minimumOrderQuantity !== undefined) updateData.minimumOrderQuantity = Number(payload.minimumOrderQuantity);
    if (payload.pricePerCard !== undefined) updateData.pricePerCard = Number(payload.pricePerCard);
    if (payload.includesRSVPCard !== undefined) updateData.includesRSVPCard = payload.includesRSVPCard === 'true' || payload.includesRSVPCard === true;

    updateData.updatedAt = admin.firestore.FieldValue.serverTimestamp();

    // Handle Images
    let currentImages = doc.data().showcaseImages || [];

    // If payload.showcaseImages is provided (as string/array of URLs), update the base list
    if (payload.showcaseImages !== undefined) {
      if (typeof payload.showcaseImages === 'string') {
        try { payload.showcaseImages = JSON.parse(payload.showcaseImages); } catch { }
      }
      if (Array.isArray(payload.showcaseImages)) {
        currentImages = payload.showcaseImages;
      }
    }

    // Upload new files and append
    if (files.length > 0) {
      const storage = getStorageBucket();
      for (const file of files) {
        const fileName = `invitationCards/${vendorId}/${crypto.randomUUID()}_${file.originalname}`;
        const fileUpload = storage.file(fileName);

        await fileUpload.save(file.buffer, {
          metadata: { contentType: file.mimetype },
        });

        const [url] = await fileUpload.getSignedUrl({
          action: 'read',
          expires: '03-01-2035',
        });

        currentImages.push(url);
      }
    }

    updateData.showcaseImages = currentImages;

    await docRef.update(updateData);
    const updated = await docRef.get();

    res.json({
      status: 'success',
      message: 'Invitation card updated successfully',
      data: formatCard(updated),
    });
  } catch (error) {
    console.error('❌ Error updating invitation card:', error);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// ✅ Delete Invitation Card
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const cardId = req.params.id;

    const docRef = db.collection('invitationCards').doc(cardId);
    const doc = await docRef.get();

    if (!doc.exists) {
      return res.status(404).json({ status: 'error', message: 'Invitation card not found' });
    }

    if (doc.data().vendorId !== vendorId) {
      return res.status(403).json({ status: 'error', message: 'Access denied' });
    }

    await docRef.delete();

    res.json({ status: 'success', message: 'Invitation card deleted successfully' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

module.exports = router;
