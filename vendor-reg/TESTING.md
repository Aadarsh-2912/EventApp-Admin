# Testing Vendor Signup and Login

This guide helps you test the vendor signup and login endpoints.

## Prerequisites

1. **Server must be running:**
   ```bash
   npm run dev
   # or
   npm start
   ```

2. **Firebase must be configured:**
   - Ensure `.env` file has all required Firebase credentials
   - Firestore must be accessible

## Quick Test (Automated)

Run the automated test script:

```bash
npm run test:vendor-auth
```

This will:
- ✅ Test signup initiation
- ✅ Test signup verification
- ✅ Test login initiation
- ✅ Test login verification
- ✅ Test resend OTP

**Note:** In development mode, OTPs are logged to the server console. Check your server logs to see the OTP if it's not included in the response.

## Manual Testing with cURL

### 1. Test Signup Initiation

```bash
curl -X POST http://localhost:5000/api/vendors/signup/initiate \
  -H "Content-Type: application/json" \
  -d '{
    "name": "John Doe",
    "businessName": "Event Solutions",
    "businessAddress": {
      "address": "123 Main St, City, State",
      "location": {
        "coordinates": [-122.4194, 37.7749]
      }
    },
    "email": "john@example.com",
    "phoneNumber": "+1234567890",
    "termsAndConditions": true,
    "whatsappNumber": true,
    "password": "SecurePass123!"
  }'
```

**Response:**
```json
{
  "status": "success",
  "message": "OTP sent successfully",
  "data": {
    "phoneNumber": "+1234567890",
    "expiresIn": "10 minutes",
    "tempSignupId": "...",
    "otp": "1234"  // Only in dev mode
  }
}
```

### 2. Test Signup Verification

```bash
curl -X POST http://localhost:5000/api/vendors/signup/verify \
  -H "Content-Type: application/json" \
  -d '{
    "phoneNumber": "+1234567890",
    "otp": "1234",
    "tempSignupId": "your-temp-signup-id"
  }'
```

**Response:**
```json
{
  "status": "success",
  "message": "Vendor registered successfully",
  "data": {
    "vendorId": "firebase-uid",
    "email": "john@example.com",
    "phoneNumber": "+1234567890",
    "phoneVerified": true
  }
}
```

### 3. Test Login Initiation

```bash
curl -X POST http://localhost:5000/api/vendors/login/initiate \
  -H "Content-Type: application/json" \
  -d '{
    "phoneNumber": "+1234567890"
  }'
```

**Response:**
```json
{
  "status": "success",
  "message": "OTP sent successfully",
  "data": {
    "phoneNumber": "+1234567890",
    "expiresIn": "10 minutes",
    "otp": "5678"  // Only in dev mode
  }
}
```

### 4. Test Login Verification

```bash
curl -X POST http://localhost:5000/api/vendors/login/verify \
  -H "Content-Type: application/json" \
  -d '{
    "phoneNumber": "+1234567890",
    "otp": "5678"
  }'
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
      "email": "john@example.com",
      "phoneNumber": "+1234567890",
      "phoneVerified": true
    }
  }
}
```

### 5. Test Resend OTP

```bash
curl -X POST http://localhost:5000/api/vendors/login/resend-otp \
  -H "Content-Type: application/json" \
  -d '{
    "phoneNumber": "+1234567890"
  }'
```

## Testing with Postman

1. **Import Collection:**
   - Create a new collection in Postman
   - Add the endpoints above as requests

2. **Environment Variables:**
   - Create a Postman environment
   - Add variables:
     - `base_url`: `http://localhost:5000`
     - `phone_number`: Your test phone number
     - `otp`: OTP from server logs

3. **Test Flow:**
   - Run signup initiation → Save `tempSignupId` and `otp`
   - Run signup verify → Save `vendorId`
   - Run login initiation → Save new `otp`
   - Run login verify → Save `customToken`

## Common Issues

### Issue: "No account found with this phone number"
- **Solution:** Make sure you've completed signup first, or use a phone number that was registered

### Issue: "Invalid or expired OTP"
- **Solution:** 
  - OTPs expire after 10 minutes
  - Max 5 verification attempts per OTP
  - Request a new OTP if expired

### Issue: "Email already exists"
- **Solution:** Use a unique email address for each test

### Issue: "Phone number already registered"
- **Solution:** Use a different phone number or delete the test vendor from Firestore

### Issue: OTP not in response
- **Solution:** Check server console logs - OTPs are logged there in development mode

## Development Mode Notes

- **OTP Display:** In development (`NODE_ENV !== 'production'`), OTPs are included in API responses
- **SMS Logging:** OTPs are also logged to the server console
- **Production:** In production, OTPs are only sent via SMS (configure SMS service)

## Next Steps After Testing

1. **Configure SMS Service:** Update `utils/smsService.js` with your SMS provider
2. **Set Production Mode:** Set `NODE_ENV=production` to disable OTP in responses
3. **Test with Mobile App:** Integrate the endpoints with your mobile app

