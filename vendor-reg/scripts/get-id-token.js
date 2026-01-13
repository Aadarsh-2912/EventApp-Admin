require('dotenv').config();
const { initFirebase, getAdmin } = require('../config/firebase');
const axios = require('axios');

// Initialize Firebase Admin
initFirebase();
const admin = getAdmin();

const phoneNumber = process.argv[2] || '+919883866948';
const WEB_API_KEY = process.env.FIREBASE_WEB_API_KEY;

if (!WEB_API_KEY) {
    console.error('❌ Error: FIREBASE_WEB_API_KEY is missing in .env file.');
    console.error('Please add your Firebase Web API Key to .env as FIREBASE_WEB_API_KEY=...');
    console.error('You can find this in Firebase Console -> Project Settings -> General -> Web API Key');
    process.exit(1);
}

(async () => {
    try {
        console.log(`\n� Processing for phone number: ${phoneNumber}`);

        // 1. Get or Create User
        let uid;
        try {
            const userRecord = await admin.auth().getUserByPhoneNumber(phoneNumber);
            uid = userRecord.uid;
            console.log(`✅ Found existing user: ${uid}`);
        } catch (error) {
            if (error.code === 'auth/user-not-found') {
                console.log('User not found. Creating new test user...');
                const newUser = await admin.auth().createUser({
                    phoneNumber: phoneNumber,
                    displayName: 'Test User',
                    verified: true
                });
                uid = newUser.uid;
                console.log(`✅ Created new user: ${uid}`);
            } else {
                throw error;
            }
        }

        // 2. Set Vendor Role (Optional but good for testing)
        await admin.auth().setCustomUserClaims(uid, { role: 'vendor' });
        console.log('✅ Set custom claim { role: "vendor" }');

        // 3. Generate Custom Token
        const customToken = await admin.auth().createCustomToken(uid, { role: 'vendor' });
        console.log('✅ Generated Custom Token');

        // 4. Exchange Custom Token for ID Token
        console.log('🔄 Exchanging Custom Token for ID Token...');
        const response = await axios.post(
            `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${WEB_API_KEY}`,
            {
                token: customToken,
                returnSecureToken: true
            }
        );

        const idToken = response.data.idToken;
        console.log('\n✨ SUCCESS! Here is your Firebase ID Token:');
        console.log('---------------------------------------------------');
        console.log(idToken);
        console.log('---------------------------------------------------');
        console.log('\n� Copy this token and paste it into the "idToken" field in Postman.');

        process.exit(0);
    } catch (error) {
        console.error('\n❌ Error:', error.response ? error.response.data : error.message);
        process.exit(1);
    }
})();
