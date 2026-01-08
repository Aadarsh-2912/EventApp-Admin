require('dotenv').config();
console.log('Loaded ENV:', !!process.env.FIREBASE_PROJECT_ID);

(async () => {
  const { getFirestore } = require('./config/firebase');
  const db = getFirestore();
  try {
    await db.collection('test').add({ message: 'Hello Firestore' });
    console.log('✅ Firestore connection OK');
  } catch (err) {
    console.error('❌ Firestore connection failed:', err);
  }
})();
