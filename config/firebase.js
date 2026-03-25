const admin = require('firebase-admin');

let db;
let auth;
let storage;

const initFirebase = () => {
    if (admin.apps.length > 0) {
        console.info('[Firebase] Already initialized (Global).');
        return admin.app();
    }

    try {
        const privateKey = process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n');
        admin.initializeApp({
            credential: admin.credential.cert({
                projectId: process.env.FIREBASE_PROJECT_ID,
                clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
                privateKey: privateKey,
            }),
            storageBucket: process.env.FIREBASE_STORAGE_BUCKET || `${process.env.FIREBASE_PROJECT_ID}.appspot.com`,
            databaseURL: process.env.FIREBASE_DATABASE_URL
        });
        console.log('[Firebase] Global initialization successful');
    } catch (error) {
        console.error('[Firebase] Global initialization error:', error.message);
    }
    return admin.app();
};

const getFirestore = () => {
    if (admin.apps.length === 0) initFirebase();
    return admin.firestore();
};

const getAuth = () => {
    if (admin.apps.length === 0) initFirebase();
    return admin.auth();
};

const getStorage = () => {
    if (admin.apps.length === 0) initFirebase();
    return admin.storage();
};

const getMessaging = () => {
    if (admin.apps.length === 0) initFirebase();
    return admin.messaging();
};

module.exports = {
    initFirebase,
    getFirestore,
    getAuth,
    getStorage,
    getMessaging,
    admin
};
