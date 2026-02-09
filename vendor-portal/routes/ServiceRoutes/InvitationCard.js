const express = require('express');
const multer = require('multer');
const router = express.Router();
const { getFirestore, getAdmin } = require('../../config/firebase');
const verifyToken = require('../../middlewares/authMiddleware');

const db = getFirestore();
const admin = getAdmin();
const bucket = admin.storage().bucket();
const invitationCollection = db.collection('invitationCards');

// 🔹 Multer for media uploads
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

// 🔹 Helper: Upload media to Firebase Storage
async function uploadMediaToFirebase(fileBuffer, filename, folder) {
  const file = bucket.file(`${folder}/${Date.now()}_${filename}`);
  await file.save(fileBuffer, {
    metadata: { contentType: 'image/jpeg' },
  });
  await file.makePublic();
  return file.publicUrl();
}

// 🔹 POST /api/invitation-cards (Create Card)
router.post(
  '/',
  verifyToken,
  upload.array('media', 10),
  async (req, res) => {
    try {
      const vendorId = req.user.uid;
      const payload = req.body || {};

      // Convert booleans and numbers
      payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;
      payload.includesRSVPCard = payload.includesRSVPCard === 'true' || payload.includesRSVPCard === true;
      payload.minimumOrderQuantity = Number(payload.minimumOrderQuantity) || 0;
      payload.pricePerCard = Number(payload.pricePerCard) || 0;

      const mediaFiles = req.files || [];
      const mediaItems = [];

      for (let i = 0; i < mediaFiles.length; i++) {
        const file = mediaFiles[i];
        const url = await uploadMediaToFirebase(file.buffer, file.originalname, 'invitation-cards/work');

        mediaItems.push({
          url,
          filename: file.originalname,
          mimetype: file.mimetype
        });
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const docRef = await invitationCollection.add({
        vendorId,
        productTitle: payload.productTitle || '',
        eventType: payload.eventType || '',
        religion: payload.religion || '',
        cardType: payload.cardType || '',
        printingStyle: payload.printingStyle || '',
        cardMaterial: payload.cardMaterial || '',
        description: payload.description || '',
        minimumOrderQuantity: payload.minimumOrderQuantity,
        deliveryTimeframe: payload.deliveryTimeframe || '',
        includesRSVPCard: payload.includesRSVPCard,
        pricePerCard: payload.pricePerCard,
        media: mediaItems,
        termsAccepted: payload.termsAccepted,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const created = await docRef.get();

      // Update vendor profile with service and onboarding status
      await db.collection('vendors').doc(vendorId).update({
        service: 'InvitationCard',
        is_onboarded: true
      });

      res.status(201).json({ status: 'success', message: 'Invitation card created successfully', data: formatCard(created) });
    } catch (error) {
      console.error('Card creation failed:', error);
      res.status(500).json({ status: 'error', message: error.message });
    }
  }
);

// 🔹 GET /api/invitation-cards (Get all by vendor)
router.get('/', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const snapshot = await invitationCollection.where('vendorId', '==', vendorId).get();
    const cards = snapshot.docs.map(formatCard).filter(Boolean);
    res.json({ status: 'success', count: cards.length, data: cards });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// 🔹 GET /api/invitation-cards/:id (Get single)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const doc = await invitationCollection.doc(req.params.id).get();
    if (!doc.exists) return res.status(404).json({ status: 'error', message: 'Card not found' });
    if (doc.data().vendorId !== vendorId) return res.status(403).json({ status: 'error', message: 'Access denied' });
    res.json({ status: 'success', data: formatCard(doc) });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// 🔹 PUT /api/invitation-cards/:id (Update Card)
router.put('/:id', verifyToken, upload.array('media', 10), async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const cardId = req.params.id;
    const payload = req.body || {};

    const docRef = invitationCollection.doc(cardId);
    const doc = await docRef.get();
    if (!doc.exists) return res.status(404).json({ status: 'error', message: 'Card not found' });
    if (doc.data().vendorId !== vendorId) return res.status(403).json({ status: 'error', message: 'Access denied' });

    if (payload.termsAccepted !== undefined) payload.termsAccepted = payload.termsAccepted === 'true' || payload.termsAccepted === true;
    if (payload.includesRSVPCard !== undefined) payload.includesRSVPCard = payload.includesRSVPCard === 'true' || payload.includesRSVPCard === true;
    if (payload.minimumOrderQuantity !== undefined) payload.minimumOrderQuantity = Number(payload.minimumOrderQuantity);
    if (payload.pricePerCard !== undefined) payload.pricePerCard = Number(payload.pricePerCard);

    let mediaItems = [];
    if (payload.media !== undefined) {
      if (typeof payload.media === 'string') {
        try { payload.media = JSON.parse(payload.media); } catch { }
      }
      if (Array.isArray(payload.media)) mediaItems = payload.media;
    } else {
      mediaItems = doc.data().media || [];
    }

    const mediaFiles = req.files || [];
    for (let i = 0; i < mediaFiles.length; i++) {
      const file = mediaFiles[i];
      const url = await uploadMediaToFirebase(file.buffer, file.originalname, 'invitation-cards/work');
      mediaItems.push({
        url,
        filename: file.originalname,
        mimetype: file.mimetype
      });
    }

    const updateData = {
      ...payload,
      media: mediaItems,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    await docRef.update(updateData);
    const updated = await docRef.get();
    res.json({ status: 'success', message: 'Card updated successfully', data: formatCard(updated) });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// 🔹 DELETE /api/invitation-cards/:id
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const vendorId = req.user.uid;
    const docRef = invitationCollection.doc(req.params.id);
    const doc = await docRef.get();
    if (!doc.exists) return res.status(404).json({ status: 'error', message: 'Card not found' });
    if (doc.data().vendorId !== vendorId) return res.status(403).json({ status: 'error', message: 'Access denied' });
    await docRef.delete();
    res.json({ status: 'success', message: 'Card deleted successfully' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

module.exports = router;
