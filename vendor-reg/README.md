# EventApp Admin Dashboard Backend

Node.js backend for the admin dashboard.

## Setup

1. Install dependencies:
```bash
npm install
```

2. Create a `.env` file based on `.env.example`:
```bash
cp .env.example .env
```

3. Update the `.env` file with your Firebase service account credentials:
```
# Firebase service account settings
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_CLIENT_EMAIL=firebase-adminsdk@your-project-id.iam.gserviceaccount.com
# Remember to replace actual newlines in the private key with \n
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# Optional: override Firestore emulator or RTDB url
# FIREBASE_DATABASE_URL=https://your-project-id.firebaseio.com

# Server port (optional)
# PORT=5000
```

4. Start the server:
```bash
# Development mode (with nodemon)
npm run dev

# Production mode
npm start
```

## Firebase Setup

This backend uses Firebase (Firestore, Storage, and Auth) via the Firebase Admin SDK. The initialization logic lives in `config/firebase.js`.

1. Create a Firebase project (or reuse an existing one) at [Firebase Console](https://console.firebase.google.com/).
2. Generate a service account key from **Project Settings → Service Accounts → Generate new private key**.
3. Store the credentials in your `.env` file as shown above. When copying the private key, replace real newline characters with `\n` so it can be stored on a single line.
4. Optionally configure the Firestore or Realtime Database location with `FIREBASE_DATABASE_URL`.
5. Start the server and verify connectivity with `GET /api/test-db`.

> **Tip:** If you're using the Firebase emulator suite locally, export the emulator credentials to the same environment variables before starting the server.

## Authentication

This backend uses **token-based authentication** where the mobile app handles user login and sends Firebase ID tokens to the backend for verification.

### How it works:
1. **Mobile app** handles user login using Firebase Authentication SDK (email/password, Google Sign-In, etc.)
2. **Mobile app** receives a Firebase ID token after successful login
3. **Mobile app** sends the ID token to the backend in the `Authorization` header: `Bearer <idToken>`
4. **Backend** verifies the token using Firebase Admin SDK

### API Endpoints:

- **`POST /api/auth/verify-token`** - Verify a Firebase ID token
  - Body: `{ "idToken": "..." }`
  - Returns: User information if token is valid

- **`GET /api/auth/me`** - Get current user info from Authorization header
  - Header: `Authorization: Bearer <idToken>`
  - Returns: User information

### Protected Routes:
Most routes require authentication. Include the Firebase ID token in the `Authorization` header:
```
Authorization: Bearer <firebase-id-token>
```

The `verifyToken` middleware (used by protected routes) automatically verifies tokens using the Admin SDK.

## Vendor Signup with OTP Verification

Vendor registration requires phone number verification via OTP (One-Time Password).

### Signup Flow:

1. **Initiate Signup** - Submit vendor details and receive OTP
2. **Verify OTP** - Submit OTP to complete registration
3. **Optional: Resend OTP** - Request a new OTP if needed

### API Endpoints:

#### 1. `POST /api/vendors/signup/initiate`
Initiate vendor signup and send OTP to phone number.

**Request Body:**
```json
{
  "name": "John Doe",
  "businessName": "Event Solutions",
  "businessAddress": {
    "address": "123 Main St, City, State",
    "location": {
      "coordinates": [longitude, latitude]
    }
  },
  "email": "john@eventsolutions.com",
  "phoneNumber": "+1234567890",
  "whatsappNumber": "+1234567890", // optional
  "termsAndConditions": true,
  "service": "venue",
  "password": "securePassword123"
}
```

**Response:**
```json
{
  "status": "success",
  "message": "OTP sent successfully",
  "data": {
    "phoneNumber": "+1234567890",
    "expiresIn": "10 minutes",
    "tempSignupId": "abc123..."
  }
}
```

#### 2. `POST /api/vendors/signup/verify`
Verify OTP and complete vendor registration.

**Request Body:**
```json
{
  "phoneNumber": "+1234567890",
  "otp": "1234",
  "tempSignupId": "abc123..." // optional, can find by phone number
}
```

**Response:**
```json
{
  "status": "success",
  "message": "Vendor registered successfully",
  "data": {
    "vendorId": "firebase-uid",
    "email": "john@eventsolutions.com",
    "phoneNumber": "+1234567890",
    "phoneVerified": true
  }
}
```

#### 3. `POST /api/vendors/signup/resend-otp`
Resend OTP if not received or expired.

**Request Body:**
```json
{
  "phoneNumber": "+1234567890",
  "tempSignupId": "abc123..." // optional
}
```

### OTP Details:
- **Format:** 4-digit code
- **Validity:** 10 minutes
- **Max Attempts:** 5 verification attempts per OTP
- **Storage:** OTPs are stored in Firestore collection `_otp_verifications`

### SMS Service Configuration:

The SMS service is currently a placeholder. To enable actual SMS sending:

1. **Option 1: Twilio** (Recommended)
   - Install: `npm install twilio`
   - Add to `.env`:
     ```
     TWILIO_ACCOUNT_SID=your_account_sid
     TWILIO_AUTH_TOKEN=your_auth_token
     TWILIO_PHONE_NUMBER=your_twilio_number
     ```
   - Update `utils/smsService.js` with Twilio implementation

2. **Option 2: AWS SNS**
   - Install: `npm install aws-sdk`
   - Configure AWS credentials
   - Update `utils/smsService.js` with AWS SNS implementation

3. **Option 3: Firebase Cloud Functions**
   - Create a Cloud Function to send SMS
   - Call the function from `utils/smsService.js`

**Note:** In development mode, OTPs are logged to the console for testing purposes.

## Vendor Login with Phone Number and OTP

Vendor login uses phone number verification via OTP (One-Time Password) instead of traditional password-based login.

### Login Flow:

1. **Initiate Login** - Submit phone number and receive OTP
2. **Verify OTP** - Submit OTP to complete login and receive custom token
3. **Optional: Resend OTP** - Request a new OTP if needed
4. **Exchange Custom Token** - Mobile app exchanges custom token for Firebase ID token

### API Endpoints:

#### 1. `POST /api/vendors/login/initiate`
Initiate vendor login and send OTP to registered phone number.

**Request Body:**
```json
{
  "phoneNumber": "+1234567890"
}
```

**Response:**
```json
{
  "status": "success",
  "message": "OTP sent successfully",
  "data": {
    "phoneNumber": "+1234567890",
    "expiresIn": "10 minutes"
  }
}
```

**Error Responses:**
- `404` - No account found with this phone number
- `400` - Invalid phone number format
- `500` - Failed to send OTP

#### 2. `POST /api/vendors/login/verify`
Verify OTP and complete login. Returns a Firebase custom token.

**Request Body:**
```json
{
  "phoneNumber": "+1234567890",
  "otp": "1234"
}
```

**Response:**
```json
{
  "status": "success",
  "message": "Login successful",
  "data": {
    "customToken": "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
    "vendor": {
      "vendorId": "firebase-uid",
      "name": "John Doe",
      "businessName": "Event Solutions",
      "email": "john@eventsolutions.com",
      "phoneNumber": "+1234567890",
      "phoneVerified": true
    },
    "instructions": {
      "message": "Exchange customToken for ID token using Firebase SDK",
      "sdkMethod": "signInWithCustomToken(customToken)",
      "note": "Use the returned ID token in Authorization header for protected routes"
    }
  }
}
```

**Error Responses:**
- `400` - Invalid or expired OTP
- `404` - Vendor not found
- `500` - Server error

#### 3. `POST /api/vendors/login/resend-otp`
Resend OTP if not received or expired.

**Request Body:**
```json
{
  "phoneNumber": "+1234567890"
}
```

**Response:**
```json
{
  "status": "success",
  "message": "OTP resent successfully",
  "data": {
    "phoneNumber": "+1234567890",
    "expiresIn": "10 minutes"
  }
}
```

### Mobile App Integration:

After receiving the `customToken` from the login verification endpoint:

1. **Exchange Custom Token for ID Token:**
   ```javascript
   // React Native / Firebase SDK
   const credential = await auth().signInWithCustomToken(customToken);
   const idToken = await credential.user.getIdToken();
   ```

2. **Use ID Token for Protected Routes:**
   ```javascript
   // Include in API requests
   headers: {
     'Authorization': `Bearer ${idToken}`
   }
   ```

### Security Features:
- ✅ Phone number validation
- ✅ OTP expiration (10 minutes)
- ✅ Rate limiting (max 5 verification attempts per OTP)
- ✅ Custom token with vendor claims
- ✅ Last login timestamp tracking

### OTP Details:
- **Format:** 4-digit code
- **Validity:** 10 minutes
- **Max Attempts:** 5 verification attempts per OTP
- **Purpose:** 'login' (separate from 'signup' OTPs)

## Testing

### Smoke Tests (DB + API)

Use the bundled smoke test script to verify Firestore connectivity and all major API surfaces.

```bash
npm run smoke
```

Environment variables:

- `TEST_API_BASE_URL` – Optional base URL for the API (defaults to `http://localhost:${PORT||5000}`).
- `TEST_BEARER_TOKEN` – Optional bearer token used for protected endpoints. Tests that require auth are skipped when the token is missing.
- `TEST_REQUEST_TIMEOUT` – Optional per-request timeout in milliseconds (defaults to `10000`).

The script writes a timestamped document to Firestore (`_smoke_tests/last_run`) and prints a summary table with pass/fail/skip results for every API call.

### Comprehensive API Tests (Create Entries)

Use the comprehensive test script to create entries in all databases and test all API endpoints:

```bash
npm run test:all
```

**Prerequisites:**
1. Server must be running (`npm run dev` or `npm start`)
2. `TEST_BEARER_TOKEN` environment variable must be set with a valid authentication token

**What it tests:**
- ✅ Firestore connectivity
- ✅ All public endpoints (Root, Health, predefined options)
- ✅ Creates entries in all service databases:
  - Venues
  - Catering
  - Florist
  - Decoration
  - Photography & Videography
  - Makeup
  - Car Rental
  - Religious Officiant
  - Delivery Partner
  - Music & Entertainment
  - Bawarchi
  - Invitation Cards
- ✅ Tests GET endpoints after creation
- ✅ Uses dummy images for file uploads

**Environment variables:**
- `TEST_API_BASE_URL` – Optional base URL (defaults to `http://localhost:${PORT||5000}`)
- `TEST_BEARER_TOKEN` – **Required** for creating entries (Firebase ID token)
- `TEST_REQUEST_TIMEOUT` – Optional timeout in milliseconds (defaults to `30000`)
- `TEST_SKIP_FILE_UPLOADS` – Set to `true` to skip file uploads if Firebase Storage bucket is not configured (defaults to `false`)

**Note:** If you get "bucket does not exist" errors, you can either:
1. Configure Firebase Storage in your Firebase project, or
2. Run tests without file uploads: `TEST_SKIP_FILE_UPLOADS=true npm run test:all`

The script creates test data in all collections and verifies that entries can be created and retrieved successfully.