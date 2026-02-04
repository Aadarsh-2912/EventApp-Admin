const admin = require('firebase-admin');

let db;

const initFirebase = () => {
    try {
        if (admin.apps.length > 0) {
            db = admin.firestore();
            return;
        }

        const privateKey = process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n');
        admin.initializeApp({
            credential: admin.credential.cert({
                projectId: process.env.FIREBASE_PROJECT_ID,
                clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
                privateKey: privateKey,
            }),
            storageBucket: process.env.FIREBASE_STORAGE_BUCKET
        });
        db = admin.firestore();
        console.log('Firebase initialized successfully');
    } catch (error) {
        console.error('Firebase initialization error:', error);
    }
};

const getFirestore = () => {
    if (!db) {
        initFirebase();
    }
    return db;
};

const getAuth = () => {
    return admin.auth();
};

const getStorage = () => {
    return admin.storage();
};

module.exports = {
    initFirebase,
    getFirestore,
    getAuth,
    getStorage
};
