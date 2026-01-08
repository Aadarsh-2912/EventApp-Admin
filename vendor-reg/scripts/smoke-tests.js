const path = require('path');
const os = require('os');
const axios = require('axios');

require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const { getFirestore, getAdmin } = require('../config/firebase');

const DEFAULT_PORT = process.env.PORT || 5000;
const baseURL = process.env.TEST_API_BASE_URL || `http://localhost:${DEFAULT_PORT}`;
const authToken = process.env.TEST_BEARER_TOKEN;
const requestTimeout = Number(process.env.TEST_REQUEST_TIMEOUT || 10000);

const http = axios.create({
  baseURL,
  timeout: requestTimeout,
});

const apiTests = [
  { name: 'Root', method: 'get', url: '/' },
  { name: 'Health', method: 'get', url: '/health' },
  { name: 'Vendors', method: 'get', url: '/api/vendors', auth: true },
  { name: 'Users', method: 'get', url: '/api/users', auth: true },
  { name: 'Invitation Cards', method: 'get', url: '/api/invitation-cards', auth: true },
  { name: 'Venues', method: 'get', url: '/api/venues', auth: true },
  { name: 'Catering', method: 'get', url: '/api/catering', auth: true },
  { name: 'Florist', method: 'get', url: '/api/florist', auth: true },
  { name: 'Decoration', method: 'get', url: '/api/decoration', auth: true },
  { name: 'Photography', method: 'get', url: '/api/photography', auth: true },
  { name: 'Makeup', method: 'get', url: '/api/makeup', auth: true },
  { name: 'Car Rental', method: 'get', url: '/api/car-rental', auth: true },
  { name: 'Religious Officiant', method: 'get', url: '/api/religious-officiant', auth: true },
  { name: 'Delivery Partner', method: 'get', url: '/api/delivery-partner', auth: true },
  { name: 'Music & Entertainment', method: 'get', url: '/api/music-entertainment', auth: true },
  { name: 'Bawarchi', method: 'get', url: '/api/bawarchi', auth: true },
  { name: 'Music groups', method: 'get', url: '/api/music-entertainment/groups/predefined' },
  { name: 'Bawarchi options', method: 'get', url: '/api/bawarchi/options/predefined' },
];

const resultRows = [];

const recordResult = (entry) => {
  resultRows.push({
    Test: entry.name,
    Status: entry.status,
    HTTP: entry.httpStatus ?? '-',
    Detail: entry.detail ?? '',
  });

  const icon = entry.status === 'passed' ? '✅' : entry.status === 'skipped' ? '⚠️' : '❌';
  console.log(`${icon} ${entry.name} (${entry.status}) ${entry.detail ? `- ${entry.detail}` : ''}`);
};

async function testFirestore() {
  try {
    const db = getFirestore();
    const adminSdk = getAdmin();
    await db.collection('_smoke_tests').doc('last_run').set({
      host: os.hostname(),
      timestamp: adminSdk.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    recordResult({ name: 'Firestore connectivity', status: 'passed' });
  } catch (error) {
    recordResult({
      name: 'Firestore connectivity',
      status: 'failed',
      detail: error.message,
    });
  }
}

async function runApiTest(test) {
  if (test.auth && !authToken) {
    recordResult({
      name: test.name,
      status: 'skipped',
      detail: 'Missing TEST_BEARER_TOKEN',
    });
    return;
  }

  try {
    const headers = {};
    if (test.auth) {
      headers.Authorization = `Bearer ${authToken}`;
    }

    const response = await http.request({
      method: test.method,
      url: test.url,
      data: test.data,
      headers,
    });

    const expected = test.expectStatus || 200;
    if (response.status === expected) {
      recordResult({
        name: test.name,
        status: 'passed',
        httpStatus: response.status,
      });
    } else {
      recordResult({
        name: test.name,
        status: 'failed',
        httpStatus: response.status,
        detail: `Expected ${expected}, received ${response.status}`,
      });
    }
  } catch (error) {
    const status = error.response?.status;
    if (status && status === test.expectStatus) {
      recordResult({
        name: test.name,
        status: 'passed',
        httpStatus: status,
      });
      return;
    }

    recordResult({
      name: test.name,
      status: 'failed',
      httpStatus: status ?? 'NO_RESPONSE',
      detail: error.response?.data?.message || error.message,
    });
  }
}

async function run() {
  console.log('Running smoke tests...');
  console.log(`Base URL: ${baseURL}`);
  console.log(`Auth token ${authToken ? 'provided' : 'missing'} (used for protected endpoints)`);

  await testFirestore();

  for (const test of apiTests) {
    await runApiTest(test);
  }

  console.log('\nSummary');
  console.table(resultRows);

  const failed = resultRows.filter((row) => row.Status === 'failed').length;
  process.exitCode = failed ? 1 : 0;
}

run().catch((error) => {
  console.error('Smoke tests crashed:', error);
  process.exit(1);
});

