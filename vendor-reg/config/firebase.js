const admin = require('firebase-admin');

let firebaseApp = null;

const initFirebase = () => {
  if (admin.apps.length > 0) {
    if (!firebaseApp) firebaseApp = admin.app();
    console.info('[Firebase] Already initialized.');
    return firebaseApp;
  }

  const {
    FIREBASE_PROJECT_ID,
    FIREBASE_CLIENT_EMAIL,
    FIREBASE_PRIVATE_KEY,
    FIREBASE_DATABASE_URL,
    FIREBASE_STORAGE_BUCKET
  } = process.env;

  if (!FIREBASE_PROJECT_ID || !FIREBASE_CLIENT_EMAIL || !FIREBASE_PRIVATE_KEY) {
    throw new Error('Firebase env vars missing. Check FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY.');
  }

  const credential = admin.credential.cert({
    projectId: FIREBASE_PROJECT_ID,
    clientEmail: FIREBASE_CLIENT_EMAIL,
    privateKey: FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')
  });

  // Default storage bucket to {project-id}.appspot.com if not specified
  const storageBucket = FIREBASE_STORAGE_BUCKET || `${FIREBASE_PROJECT_ID}.appspot.com`;

  firebaseApp = admin.initializeApp({
    credential,
    storageBucket,
    ...(FIREBASE_DATABASE_URL ? { databaseURL: FIREBASE_DATABASE_URL } : {})
  });

  console.info(`[Firebase] Initialized successfully for project: ${FIREBASE_PROJECT_ID}`);
  return firebaseApp;
};

const getFirestore = () => {
  if (!firebaseApp) initFirebase();
  return admin.firestore();
};

const getAdmin = () => {
  if (!firebaseApp) initFirebase();
  return admin;
};

module.exports = { initFirebase, getFirestore, getAdmin };
