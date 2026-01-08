const path = require('path');
const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');

require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const { getFirestore, getAdmin } = require('../config/firebase');

const DEFAULT_PORT = process.env.PORT || 5000;
const baseURL = process.env.TEST_API_BASE_URL || `http://localhost:${DEFAULT_PORT}`;
const authToken = process.env.TEST_BEARER_TOKEN;
const requestTimeout = Number(process.env.TEST_REQUEST_TIMEOUT || 30000);
const skipFileUploads = process.env.TEST_SKIP_FILE_UPLOADS === 'true';

const http = axios.create({
  baseURL,
  timeout: requestTimeout,
});

const results = {
  passed: [],
  failed: [],
  skipped: [],
};

// Helper to create a dummy image buffer (1x1 PNG)
function createDummyImage() {
  // Minimal 1x1 PNG
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
}

// Helper to make authenticated requests
async function makeRequest(method, url, data = null, headers = {}) {
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  try {
    const config = {
      method,
      url,
      headers,
    };

    if (data) {
      if (data instanceof FormData) {
        config.data = data;
        config.headers = { ...config.headers, ...data.getHeaders() };
      } else {
        config.data = data;
      }
    }

    const response = await http.request(config);
    return { success: true, data: response.data, status: response.status };
  } catch (error) {
    return {
      success: false,
      error: error.response?.data || error.message,
      status: error.response?.status || 'NO_RESPONSE',
    };
  }
}

// Helper to check if error is storage bucket related
function isStorageBucketError(error) {
  const errorStr = typeof error === 'string' ? error : JSON.stringify(error);
  return errorStr.includes('bucket does not exist') || 
         errorStr.includes('The specified bucket') ||
         (error?.error?.code === 404 && errorStr.includes('bucket'));
}

// Helper to format error message
function formatError(error) {
  if (typeof error === 'string') return error;
  if (error?.message) return error.message;
  if (error?.error?.message) return error.error.message;
  return JSON.stringify(error);
}

// Test Firestore connectivity
async function testFirestore() {
  try {
    const db = getFirestore();
    const adminSdk = getAdmin();
    await db.collection('_test_connectivity').doc('test').set({
      test: true,
      timestamp: adminSdk.firestore.FieldValue.serverTimestamp(),
    });
    recordResult('Firestore connectivity', 'passed');
    return true;
  } catch (error) {
    recordResult('Firestore connectivity', 'failed', error.message);
    return false;
  }
}

// Record test result
function recordResult(testName, status, detail = '') {
  const result = { name: testName, status, detail };
  results[status === 'passed' ? 'passed' : status === 'skipped' ? 'skipped' : 'failed'].push(result);
  
  const icon = status === 'passed' ? '✅' : status === 'skipped' ? '⚠️' : '❌';
  console.log(`${icon} ${testName} (${status})${detail ? ` - ${detail}` : ''}`);
}

// Test Venue API
async function testVenue() {
  if (!authToken) {
    recordResult('Venue - Create', 'skipped', 'Missing TEST_BEARER_TOKEN');
    return null;
  }

  const formData = new FormData();
  formData.append('nameOfVenue', 'Test Venue');
  formData.append('phoneNumber', '+1234567890');
  formData.append('address', '123 Test Street, Test City');
  formData.append('venueSize', '5000');
  formData.append('venueTiming', 'Evening');
  formData.append('accessTimingForCaterersDecorators', '2:00 PM');
  formData.append('eventShouldEndBy', '11:00 PM');
  formData.append('graceTimeAllowed', '30 min');
  formData.append('extraChargesPerHour', '1000');
  formData.append('typeOfEvent', JSON.stringify(['Wedding', 'Birthday Party']));
  formData.append('minGuestCapacity', '100');
  formData.append('minGuestCapacityPrice', '50000');
  formData.append('maxGuestCapacity', '500');
  formData.append('maxGuestCapacityPrice', '200000');
  formData.append('guestArrangement', 'Combined seating');
  formData.append('coolingOptions', 'Centralized AC');
  formData.append('brideGroomDiningSetup', 'Customer can choose');
  formData.append('kitchenCookingAccess', 'true');
  formData.append('minDishwasherStaff', '2');
  formData.append('maxDishwasherStaff', '5');
  formData.append('minWaiterStaff', '5');
  formData.append('maxWaiterStaff', '15');
  formData.append('waiterDressType', 'Formal (Suit & Tie)');
  formData.append('entertainmentMusicRules', JSON.stringify(['Live DJ', 'Loud Music (Indoor)']));
  formData.append('amountForDecoratedStage', '10000');
  formData.append('stageDescription', 'Beautiful decorated stage');
  formData.append('generatorAvailability', 'true');
  formData.append('generatorCharge', 'Included in the price');
  formData.append('parkingSpace', 'Medium (Up to 100 Vehicles)');
  formData.append('parkingSpaceDetails', 'Parking available on premises');

  if (!skipFileUploads) {
    const imageBuffer = createDummyImage();
    formData.append('stageImages', imageBuffer, { filename: 'stage.jpg', contentType: 'image/jpeg' });
  }

  const result = await makeRequest('post', '/api/venues', formData);
  if (result.success && result.status === 201) {
    recordResult('Venue - Create', 'passed', `ID: ${result.data.data?.venueId}`);
    
    // Test GET
    const getResult = await makeRequest('get', '/api/venues');
    if (getResult.success) {
      recordResult('Venue - Get All', 'passed', `Count: ${getResult.data.count || 0}`);
    } else {
      recordResult('Venue - Get All', 'failed', getResult.error);
    }
    
    return result.data.data?.venueId;
  } else {
    const errorMsg = formatError(result.error);
    if (isStorageBucketError(result.error)) {
      recordResult('Venue - Create', 'failed', 'Firebase Storage bucket not configured. Set TEST_SKIP_FILE_UPLOADS=true to test without uploads');
    } else {
      recordResult('Venue - Create', 'failed', errorMsg);
    }
    return null;
  }
}

// Test Catering API
async function testCatering() {
  if (!authToken) {
    recordResult('Catering - Create', 'skipped', 'Missing TEST_BEARER_TOKEN');
    return null;
  }

  const formData = new FormData();
  formData.append('businessName', 'Test Catering Service');
  formData.append('phoneNumber', '+1234567890');
  formData.append('serviceLocation', 'Test City');
  formData.append('packageName', 'Premium Package');
  formData.append('typeOfPackage', 'Mixed');
  formData.append('pricePerPlate', '500');
  formData.append('minOrderSize', '50');
  formData.append('maxOrderSize', '500');
  formData.append('staffIncluded', 'true');
  formData.append('dishes', JSON.stringify([
    { dishName: 'Butter Chicken', dishType: 'Non Veg', cuisineType: 'North Indian', dishCategory: 'Main Course', price: 700 },
    { dishName: 'Dal Makhani', dishType: 'Veg', cuisineType: 'North Indian', dishCategory: 'Main Course', price: 500 }
  ]));
  formData.append('termsAccepted', 'true');

  if (!skipFileUploads) {
    const imageBuffer = createDummyImage();
    formData.append('dishImages', imageBuffer, { filename: 'dish.jpg', contentType: 'image/jpeg' });
  }

  const result = await makeRequest('post', '/api/catering', formData);
  if (result.success && result.status === 201) {
    recordResult('Catering - Create', 'passed', `ID: ${result.data.data?.cateringId}`);
    
    const getResult = await makeRequest('get', '/api/catering');
    if (getResult.success) {
      recordResult('Catering - Get All', 'passed', `Count: ${getResult.data.count || 0}`);
    }
    
    return result.data.data?.cateringId;
  } else {
    const errorMsg = formatError(result.error);
    if (isStorageBucketError(result.error)) {
      recordResult('Catering - Create', 'failed', 'Firebase Storage bucket not configured. Set TEST_SKIP_FILE_UPLOADS=true to test without uploads');
    } else {
      recordResult('Catering - Create', 'failed', errorMsg);
    }
    return null;
  }
}

// Test Florist API
async function testFlorist() {
  if (!authToken) {
    recordResult('Florist - Create', 'skipped', 'Missing TEST_BEARER_TOKEN');
    return null;
  }

  const formData = new FormData();
  formData.append('businessName', 'Test Florist Service');
  formData.append('phoneNumber', '+1234567890');
  formData.append('serviceLocation', 'Test City');
  formData.append('services', JSON.stringify([
    { serviceName: 'Wedding Stage Decoration', price: 10000 },
    { serviceName: 'Mandap Setup', price: 5000 }
  ]));
  formData.append('termsAccepted', 'true');

  if (!skipFileUploads) {
    const imageBuffer = createDummyImage();
    formData.append('media', imageBuffer, { filename: 'work.jpg', contentType: 'image/jpeg' });
  }

  const result = await makeRequest('post', '/api/florist', formData);
  if (result.success && result.status === 201) {
    recordResult('Florist - Create', 'passed', `ID: ${result.data.data?.floristId}`);
    
    const getResult = await makeRequest('get', '/api/florist');
    if (getResult.success) {
      recordResult('Florist - Get All', 'passed', `Count: ${getResult.data.count || 0}`);
    }
    
    return result.data.data?.floristId;
  } else {
    const errorMsg = formatError(result.error);
    if (isStorageBucketError(result.error)) {
      recordResult('Florist - Create', 'failed', 'Firebase Storage bucket not configured. Set TEST_SKIP_FILE_UPLOADS=true to test without uploads');
    } else {
      recordResult('Florist - Create', 'failed', errorMsg);
    }
    return null;
  }
}

// Test Decoration API
async function testDecoration() {
  if (!authToken) {
    recordResult('Decoration - Create', 'skipped', 'Missing TEST_BEARER_TOKEN');
    return null;
  }

  const formData = new FormData();
  formData.append('businessName', 'Test Decoration Service');
  formData.append('phoneNumber', '+1234567890');
  formData.append('serviceLocation', 'Test City');
  formData.append('services', JSON.stringify(['Wedding stage decoration', 'Mandap setup']));
  formData.append('packageName', 'Premium Package');
  formData.append('priceRange', '₹50,000 - ₹1,00,000');
  formData.append('customizationAvailable', 'true');
  formData.append('inclusions', JSON.stringify(['Stage setup', 'Lighting']));
  formData.append('additionalServices', JSON.stringify(['Lighting Included']));
  formData.append('description', 'Beautiful decorations');
  formData.append('termsAccepted', 'true');

  if (!skipFileUploads) {
    const imageBuffer = createDummyImage();
    formData.append('images', imageBuffer, { filename: 'decoration.jpg', contentType: 'image/jpeg' });
  }

  const result = await makeRequest('post', '/api/decoration', formData);
  if (result.success && result.status === 201) {
    recordResult('Decoration - Create', 'passed', `ID: ${result.data.data?.decorationId}`);
    
    const getResult = await makeRequest('get', '/api/decoration');
    if (getResult.success) {
      recordResult('Decoration - Get All', 'passed', `Count: ${getResult.data.count || 0}`);
    }
    
    return result.data.data?.decorationId;
  } else {
    const errorMsg = formatError(result.error);
    if (isStorageBucketError(result.error)) {
      recordResult('Decoration - Create', 'failed', 'Firebase Storage bucket not configured. Set TEST_SKIP_FILE_UPLOADS=true to test without uploads');
    } else {
      recordResult('Decoration - Create', 'failed', errorMsg);
    }
    return null;
  }
}

// Test Photography API
async function testPhotography() {
  if (!authToken) {
    recordResult('Photography - Create', 'skipped', 'Missing TEST_BEARER_TOKEN');
    return null;
  }

  const formData = new FormData();
  formData.append('businessName', 'Test Photography Service');
  formData.append('phoneNumber', '+1234567890');
  formData.append('serviceLocation', 'Test City');
  formData.append('services', JSON.stringify(['Wedding Photography', 'Wedding Videography']));
  formData.append('serviceTypeAndAmount', JSON.stringify([
    { serviceName: 'Wedding Photography', price: 10000 },
    { serviceName: 'Wedding Videography', price: 15000 }
  ]));
  formData.append('photographyDetails', JSON.stringify({
    packageName: 'Premium',
    price: 50000,
    numberOfFreeEditedPhotos: 100,
    teamMembers: 4,
    deliveryOfPhotosInDays: 15,
    photoDeliveryMethod: ['USB Drive', 'Online link (Google drive)'],
    extraCameraOnRequest: true
  }));
  formData.append('videographyDetails', JSON.stringify({
    numberOfFreeEditedVideos: 10,
    deliveryOfVideosInDays: 20,
    teamMembers: 3,
    videoDeliveryMethod: ['USB Drive'],
    videoResolution: '4k UHD (2160k)',
    extraCameraOnRequest: false
  }));
  formData.append('termsAccepted', 'true');

  if (!skipFileUploads) {
    const imageBuffer = createDummyImage();
    formData.append('media', imageBuffer, { filename: 'photo.jpg', contentType: 'image/jpeg' });
  }

  const result = await makeRequest('post', '/api/photography', formData);
  if (result.success && result.status === 201) {
    recordResult('Photography - Create', 'passed', `ID: ${result.data.data?.photographyId}`);
    
    const getResult = await makeRequest('get', '/api/photography');
    if (getResult.success) {
      recordResult('Photography - Get All', 'passed', `Count: ${getResult.data.count || 0}`);
    }
    
    return result.data.data?.photographyId;
  } else {
    const errorMsg = formatError(result.error);
    if (isStorageBucketError(result.error)) {
      recordResult('Photography - Create', 'failed', 'Firebase Storage bucket not configured. Set TEST_SKIP_FILE_UPLOADS=true to test without uploads');
    } else {
      recordResult('Photography - Create', 'failed', errorMsg);
    }
    return null;
  }
}

// Test Makeup API
async function testMakeup() {
  if (!authToken) {
    recordResult('Makeup - Create', 'skipped', 'Missing TEST_BEARER_TOKEN');
    return null;
  }

  const formData = new FormData();
  formData.append('businessName', 'Test Makeup Service');
  formData.append('phoneNumber', '+1234567890');
  formData.append('serviceLocation', 'Test City');
  formData.append('services', JSON.stringify(['Bridal Makeup', 'Engagement/Reception Makeup']));
  formData.append('packageName', 'Premium Package');
  formData.append('priceRange', '₹15,000 - ₹30,000');
  formData.append('duration', '4 hours');
  formData.append('include', JSON.stringify(['Makeup', 'Hair styling']));
  formData.append('customizationAvailable', 'true');
  formData.append('additionalServices', JSON.stringify([
    { serviceName: 'Hair Styling', price: 10000 }
  ]));
  formData.append('thingsToKnow', 'Please arrive 30 minutes early');
  formData.append('description', 'Professional bridal makeup');
  formData.append('termsAccepted', 'true');

  if (!skipFileUploads) {
    const imageBuffer = createDummyImage();
    formData.append('images', imageBuffer, { filename: 'makeup.jpg', contentType: 'image/jpeg' });
  }

  const result = await makeRequest('post', '/api/makeup', formData);
  if (result.success && result.status === 201) {
    recordResult('Makeup - Create', 'passed', `ID: ${result.data.data?.makeupId}`);
    
    const getResult = await makeRequest('get', '/api/makeup');
    if (getResult.success) {
      recordResult('Makeup - Get All', 'passed', `Count: ${getResult.data.count || 0}`);
    }
    
    return result.data.data?.makeupId;
  } else {
    const errorMsg = formatError(result.error);
    if (isStorageBucketError(result.error)) {
      recordResult('Makeup - Create', 'failed', 'Firebase Storage bucket not configured. Set TEST_SKIP_FILE_UPLOADS=true to test without uploads');
    } else {
      recordResult('Makeup - Create', 'failed', errorMsg);
    }
    return null;
  }
}

// Test Car Rental API
async function testCarRental() {
  if (!authToken) {
    recordResult('Car Rental - Create', 'skipped', 'Missing TEST_BEARER_TOKEN');
    return null;
  }

  const formData = new FormData();
  formData.append('businessName', 'Test Car Rental');
  formData.append('phoneNumber', '+1234567890');
  formData.append('serviceLocation', 'Test City');
  formData.append('cars', JSON.stringify([
    {
      brandName: 'Toyota',
      modelName: 'Camry',
      carCategory: 'Sedan',
      yearOfManufacture: 2022,
      chargesPerHour: 1000,
      extraChargesPerHour: 200
    }
  ]));
  formData.append('termsAccepted', 'true');

  if (!skipFileUploads) {
    const imageBuffer = createDummyImage();
    formData.append('carImages', imageBuffer, { filename: 'car.jpg', contentType: 'image/jpeg' });
    formData.append('carImageMetadata', JSON.stringify([{ carIndex: 0 }]));
  }

  const result = await makeRequest('post', '/api/car-rental', formData);
  if (result.success && result.status === 201) {
    recordResult('Car Rental - Create', 'passed', `ID: ${result.data.data?.carRentalId}`);
    
    const getResult = await makeRequest('get', '/api/car-rental');
    if (getResult.success) {
      recordResult('Car Rental - Get All', 'passed', `Count: ${getResult.data.count || 0}`);
    }
    
    return result.data.data?.carRentalId;
  } else {
    const errorMsg = formatError(result.error);
    if (isStorageBucketError(result.error)) {
      recordResult('Car Rental - Create', 'failed', 'Firebase Storage bucket not configured. Set TEST_SKIP_FILE_UPLOADS=true to test without uploads');
    } else {
      recordResult('Car Rental - Create', 'failed', errorMsg);
    }
    return null;
  }
}

// Test Religious Officiant API
async function testReligiousOfficiant() {
  if (!authToken) {
    recordResult('Religious Officiant - Create', 'skipped', 'Missing TEST_BEARER_TOKEN');
    return null;
  }

  const formData = new FormData();
  formData.append('fullName', 'Swami Test Das');
  formData.append('religion', 'Hinduism');
  formData.append('ceremoniesPerformed', JSON.stringify(['Marriage', 'Engagement']));
  formData.append('languagesSpoken', JSON.stringify(['Hindi', 'English']));
  formData.append('experience', '15');
  formData.append('ceremonyFee', '5000');
  formData.append('travelingFee', '300');
  formData.append('termsAccepted', 'true');

  if (!skipFileUploads) {
    const imageBuffer = createDummyImage();
    formData.append('selfie', imageBuffer, { filename: 'selfie.jpg', contentType: 'image/jpeg' });
    formData.append('idProof', imageBuffer, { filename: 'id.jpg', contentType: 'image/jpeg' });
    formData.append('religiousCertification', imageBuffer, { filename: 'cert.jpg', contentType: 'image/jpeg' });
  }

  const result = await makeRequest('post', '/api/religious-officiant', formData);
  if (result.success && result.status === 201) {
    recordResult('Religious Officiant - Create', 'passed', `ID: ${result.data.data?.religiousOfficiantId}`);
    
    const getResult = await makeRequest('get', '/api/religious-officiant');
    if (getResult.success) {
      recordResult('Religious Officiant - Get All', 'passed', `Count: ${getResult.data.count || 0}`);
    }
    
    return result.data.data?.religiousOfficiantId;
  } else {
    const errorMsg = formatError(result.error);
    if (isStorageBucketError(result.error)) {
      recordResult('Religious Officiant - Create', 'failed', 'Firebase Storage bucket not configured. Set TEST_SKIP_FILE_UPLOADS=true to test without uploads');
    } else {
      recordResult('Religious Officiant - Create', 'failed', errorMsg);
    }
    return null;
  }
}

// Test Delivery Partner API
async function testDeliveryPartner() {
  if (!authToken) {
    recordResult('Delivery Partner - Create', 'skipped', 'Missing TEST_BEARER_TOKEN');
    return null;
  }

  const formData = new FormData();
  formData.append('fullName', 'John Delivery');
  formData.append('phoneNumber', '+1234567890');
  formData.append('vehicleName', 'Honda Activa');
  formData.append('vehicleNumber', 'MH12AB1234');
  formData.append('termsAccepted', 'true');

  if (!skipFileUploads) {
    const imageBuffer = createDummyImage();
    formData.append('selfie', imageBuffer, { filename: 'selfie.jpg', contentType: 'image/jpeg' });
    formData.append('idProof', imageBuffer, { filename: 'id.jpg', contentType: 'image/jpeg' });
    formData.append('drivingLicense', imageBuffer, { filename: 'license.jpg', contentType: 'image/jpeg' });
    formData.append('registrationCertificate', imageBuffer, { filename: 'rc.jpg', contentType: 'image/jpeg' });
  }

  const result = await makeRequest('post', '/api/delivery-partner', formData);
  if (result.success && result.status === 201) {
    recordResult('Delivery Partner - Create', 'passed', `ID: ${result.data.data?.deliveryPartnerId}`);
    
    const getResult = await makeRequest('get', '/api/delivery-partner');
    if (getResult.success) {
      recordResult('Delivery Partner - Get All', 'passed', `Count: ${getResult.data.count || 0}`);
    }
    
    return result.data.data?.deliveryPartnerId;
  } else {
    const errorMsg = formatError(result.error);
    if (isStorageBucketError(result.error)) {
      recordResult('Delivery Partner - Create', 'failed', 'Firebase Storage bucket not configured. Set TEST_SKIP_FILE_UPLOADS=true to test without uploads');
    } else {
      recordResult('Delivery Partner - Create', 'failed', errorMsg);
    }
    return null;
  }
}

// Test Music & Entertainment API
async function testMusicEntertainment() {
  if (!authToken) {
    recordResult('Music & Entertainment - Create', 'skipped', 'Missing TEST_BEARER_TOKEN');
    return null;
  }

  const formData = new FormData();
  formData.append('businessName', 'Test Music Service');
  formData.append('phoneNumber', '+1234567890');
  formData.append('serviceLocation', 'Test City');
  formData.append('group', 'DJ');
  formData.append('yearsOfExperience', '10');
  formData.append('crewMembers', '3');
  formData.append('availableEquipment', 'Professional sound system, lighting');
  formData.append('serviceDuration', '4');
  formData.append('price', '25000');
  formData.append('extraChargesPerHour', '5000');
  formData.append('description', 'Professional DJ services');
  formData.append('termsAccepted', 'true');

  if (!skipFileUploads) {
    const imageBuffer = createDummyImage();
    formData.append('images', imageBuffer, { filename: 'music.jpg', contentType: 'image/jpeg' });
  }

  const result = await makeRequest('post', '/api/music-entertainment', formData);
  if (result.success && result.status === 201) {
    recordResult('Music & Entertainment - Create', 'passed', `ID: ${result.data.data?.musicEntertainmentId}`);
    
    const getResult = await makeRequest('get', '/api/music-entertainment');
    if (getResult.success) {
      recordResult('Music & Entertainment - Get All', 'passed', `Count: ${getResult.data.count || 0}`);
    }
    
    return result.data.data?.musicEntertainmentId;
  } else {
    const errorMsg = formatError(result.error);
    if (isStorageBucketError(result.error)) {
      recordResult('Music & Entertainment - Create', 'failed', 'Firebase Storage bucket not configured. Set TEST_SKIP_FILE_UPLOADS=true to test without uploads');
    } else {
      recordResult('Music & Entertainment - Create', 'failed', errorMsg);
    }
    return null;
  }
}

// Test Bawarchi API
async function testBawarchi() {
  if (!authToken) {
    recordResult('Bawarchi - Create', 'skipped', 'Missing TEST_BEARER_TOKEN');
    return null;
  }

  const formData = new FormData();
  formData.append('businessName', 'Test Bawarchi Service');
  formData.append('phoneNumber', '+1234567890');
  formData.append('serviceLocation', 'Test City');
  formData.append('fullName', 'Chef Test Kumar');
  formData.append('yearsOfExperience', '15');
  formData.append('cuisineTypes', JSON.stringify(['North Indian', 'Mughlai']));
  formData.append('specialties', JSON.stringify(['Wedding Catering', 'Live Cooking']));
  formData.append('pricePerPlate', '500');
  formData.append('minOrderSize', '50');
  formData.append('maxOrderSize', '500');
  formData.append('staffIncluded', 'true');
  formData.append('dishes', JSON.stringify([
    { dishName: 'Butter Chicken', price: 700 },
    { dishName: 'Biryani', price: 600 }
  ]));
  formData.append('description', 'Experienced chef');
  formData.append('termsAccepted', 'true');

  if (!skipFileUploads) {
    const imageBuffer = createDummyImage();
    formData.append('images', imageBuffer, { filename: 'food.jpg', contentType: 'image/jpeg' });
  }

  const result = await makeRequest('post', '/api/bawarchi', formData);
  if (result.success && result.status === 201) {
    recordResult('Bawarchi - Create', 'passed', `ID: ${result.data.data?.bawarchiId}`);
    
    const getResult = await makeRequest('get', '/api/bawarchi');
    if (getResult.success) {
      recordResult('Bawarchi - Get All', 'passed', `Count: ${getResult.data.count || 0}`);
    }
    
    return result.data.data?.bawarchiId;
  } else {
    const errorMsg = formatError(result.error);
    if (isStorageBucketError(result.error)) {
      recordResult('Bawarchi - Create', 'failed', 'Firebase Storage bucket not configured. Set TEST_SKIP_FILE_UPLOADS=true to test without uploads');
    } else {
      recordResult('Bawarchi - Create', 'failed', errorMsg);
    }
    return null;
  }
}

// Test Invitation Card API
async function testInvitationCard() {
  if (!authToken) {
    recordResult('Invitation Card - Create', 'skipped', 'Missing TEST_BEARER_TOKEN');
    return null;
  }

  const formData = new FormData();
  formData.append('productTitle', 'Test Invitation Card');
  formData.append('eventType', 'Wedding');
  formData.append('religion', 'Hindu');
  formData.append('cardType', 'Traditional');
  formData.append('printingStyle', 'Offset');
  formData.append('cardMaterial', 'Paper');
  formData.append('description', 'Beautiful invitation card');
  formData.append('minimumOrderQuantity', '50');
  formData.append('deliveryTimeframe', '7 days');
  formData.append('includesRSVPCard', 'true');
  formData.append('pricePerCard', '50');

  if (!skipFileUploads) {
    const imageBuffer = createDummyImage();
    formData.append('showcaseImages', imageBuffer, { filename: 'card.jpg', contentType: 'image/jpeg' });
  }

  const result = await makeRequest('post', '/api/invitation-cards', formData);
  if (result.success && result.status === 201) {
    recordResult('Invitation Card - Create', 'passed', `ID: ${result.data.data?.cardId}`);
    
    const getResult = await makeRequest('get', '/api/invitation-cards');
    if (getResult.success) {
      recordResult('Invitation Card - Get All', 'passed', `Count: ${getResult.data.count || 0}`);
    }
    
    return result.data.data?.cardId;
  } else {
    const errorMsg = formatError(result.error);
    if (isStorageBucketError(result.error)) {
      recordResult('Invitation Card - Create', 'failed', 'Firebase Storage bucket not configured. Set TEST_SKIP_FILE_UPLOADS=true to test without uploads');
    } else {
      recordResult('Invitation Card - Create', 'failed', errorMsg);
    }
    return null;
  }
}

// Test public endpoints
async function testPublicEndpoints() {
  const publicTests = [
    { name: 'Root', url: '/' },
    { name: 'Health', url: '/health' },
    { name: 'Music Groups', url: '/api/music-entertainment/groups/predefined' },
    { name: 'Bawarchi Options', url: '/api/bawarchi/options/predefined' },
    { name: 'Florist Services', url: '/api/florist/services/predefined' },
    { name: 'Decoration Services', url: '/api/decoration/services/predefined' },
    { name: 'Makeup Services', url: '/api/makeup/services/predefined' },
    { name: 'Car Brands', url: '/api/car-rental/brands/predefined' },
    { name: 'Car Categories', url: '/api/car-rental/categories/predefined' },
    { name: 'Religious Options', url: '/api/religious-officiant/options/predefined' },
  ];

  for (const test of publicTests) {
    const result = await makeRequest('get', test.url);
    if (result.success) {
      recordResult(test.name, 'passed');
    } else {
      recordResult(test.name, 'failed', result.error?.message || result.error);
    }
  }
}

// Main test runner
async function runAllTests() {
  console.log('='.repeat(60));
  console.log('Running Comprehensive API Tests');
  console.log('='.repeat(60));
  console.log(`Base URL: ${baseURL}`);
  console.log(`Auth token: ${authToken ? 'Provided' : 'Missing (some tests will be skipped)'}`);
  console.log(`Skip file uploads: ${skipFileUploads ? 'Yes (Storage bucket not required)' : 'No (Storage bucket required)'}`);
  console.log('');

  // Test Firestore
  await testFirestore();

  // Test public endpoints
  console.log('\n--- Testing Public Endpoints ---');
  await testPublicEndpoints();

  // Test all service APIs
  console.log('\n--- Testing Service APIs (Creating Entries) ---');
  await testVenue();
  await testCatering();
  await testFlorist();
  await testDecoration();
  await testPhotography();
  await testMakeup();
  await testCarRental();
  await testReligiousOfficiant();
  await testDeliveryPartner();
  await testMusicEntertainment();
  await testBawarchi();
  await testInvitationCard();

  // Print summary
  console.log('\n' + '='.repeat(60));
  console.log('Test Summary');
  console.log('='.repeat(60));
  console.log(`✅ Passed: ${results.passed.length}`);
  console.log(`❌ Failed: ${results.failed.length}`);
  console.log(`⚠️  Skipped: ${results.skipped.length}`);
  console.log(`Total: ${results.passed.length + results.failed.length + results.skipped.length}`);

  if (results.failed.length > 0) {
    console.log('\nFailed Tests:');
    results.failed.forEach(test => {
      console.log(`  ❌ ${test.name}: ${test.detail}`);
    });
  }

  process.exitCode = results.failed.length > 0 ? 1 : 0;
}

// Run tests
runAllTests().catch((error) => {
  console.error('Test suite crashed:', error);
  process.exit(1);
});

