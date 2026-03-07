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

// Import routes
const userRoutes = require('./routes/userRoutes');

// Basic route
app.get('/', (req, res) => {
    res.json({ message: 'User App API is running' });
});

// Health check route
app.get('/health', (req, res) => {
    res.json({ status: 'OK', message: 'User Server is healthy' });
});

// API Routes
// API Routes
app.use('/api/users', userRoutes);
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/bookings', require('./routes/bookingRoutes'));
app.use('/api/vendors', require('./routes/vendorRoutes'));


const PORT = process.env.PORT || 5001; // Default to 5001 to avoid conflict with vendor app (5000)

app.listen(PORT, () => {
    console.log(`User Server is running on port ${PORT}`);
});
