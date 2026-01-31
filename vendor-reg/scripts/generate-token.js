require('dotenv').config();
const { initFirebase, getAdmin } = require('../config/firebase');
const axios = require('axios');

// Initialize Firebase Admin
initFirebase();
const admin = getAdmin();

const phoneNumber = process.argv[2];
const role = process.argv[3] || 'user'; // Default to user if not specified
const WEB_API_KEY = process.env.FIREBASE_WEB_API_KEY;

if (!WEB_API_KEY) {
    console.error('❌ Error: FIREBASE_WEB_API_KEY is missing in .env file.');
    process.exit(1);
}

if (!phoneNumber) {
    console.error('❌ Error: Phone number is required.');
    console.log('Usage: node scripts/generate-token.js <phoneNumber> [role]');
    process.exit(1);
}

(async () => {
    try {
        console.log(`\nProcessing for phone number: ${phoneNumber} with role: ${role}`);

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
                    displayName: `Test ${role.charAt(0).toUpperCase() + role.slice(1)}`,
                    verified: true
                });
                uid = newUser.uid;
                console.log(`✅ Created new user: ${uid}`);
            } else {
                throw error;
            }
        }

        // 2. Set Custom Claims based on role
        await admin.auth().setCustomUserClaims(uid, { role: role });
        console.log(`✅ Set custom claim { role: "${role}" }`);

        // 3. Generate Custom Token
        const customToken = await admin.auth().createCustomToken(uid, { role: role });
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

        process.exit(0);
    } catch (error) {
        console.error('\n❌ Error:', error.response ? error.response.data : error.message);
        process.exit(1);
    }
})();
