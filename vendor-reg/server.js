const express = require('express');
const cors = require('cors');
require('dotenv').config();
const { initFirebase, getFirestore } = require('./config/firebase');

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Initialize Firebase
initFirebase();
const db = getFirestore();

// Import routes
const vendorRoutes = require('./routes/vendorRoutes');

const protectedRoutes = require('./routes/protectedRoutes');
const authRoutes = require('./routes/authRoutes');


// Basic route
app.get('/', (req, res) => {
  res.json({ message: 'Admin Dashboard API is running' });
});

// Health check route
app.get('/health', (req, res) => {
  res.json({ status: 'OK', message: 'Server is healthy' });
});

// API Routes
app.use('/api/vendors', vendorRoutes);

app.use('/api', protectedRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/auth', authRoutes);

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});

