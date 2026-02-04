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
        // throw new Error('Firebase env vars missing.');
        console.warn('[Firebase] Env vars missing. Make sure .env is loaded.');
    }

    // Handle case where private key might be passed with literal \n characters
    const formattedPrivateKey = FIREBASE_PRIVATE_KEY
        ? FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')
        : undefined;

    const credential = formattedPrivateKey
        ? admin.credential.cert({
            projectId: FIREBASE_PROJECT_ID,
            clientEmail: FIREBASE_CLIENT_EMAIL,
            privateKey: formattedPrivateKey
        })
        : admin.credential.applicationDefault();

    // Default storage bucket logic
    const storageBucket = FIREBASE_STORAGE_BUCKET || (FIREBASE_PROJECT_ID ? `${FIREBASE_PROJECT_ID}.appspot.com` : undefined);

    firebaseApp = admin.initializeApp({
        credential,
        storageBucket,
        ...(FIREBASE_DATABASE_URL ? { databaseURL: FIREBASE_DATABASE_URL } : {})
    });

    console.info(`[Firebase] Initialized successfully.`);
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
