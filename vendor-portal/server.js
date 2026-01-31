const express = require('express');
const cors = require('cors');
require('dotenv').config();
const { initFirebase } = require('./config/firebase');

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Initialize Firebase
initFirebase();

// Import routes
const bookingRoutes = require('./routes/bookingRoutes');
const offerRoutes = require('./routes/offerRoutes');
const vendorRoutes = require('./routes/vendorRoutes');

// Basic route
app.get('/', (req, res) => {
    res.json({ message: 'Vendor Portal API is running' });
});

// Health check route
app.get('/health', (req, res) => {
    res.json({ status: 'OK', message: 'Server is healthy' });
});

// API Routes
app.use('/api/bookings', bookingRoutes);
app.use('/api/offers', offerRoutes);
app.use('/api/vendor', vendorRoutes);
app.use('/api/invitation-cards', require('./routes/ServiceRoutes/InvitationCard'));
app.use('/api/venues', require('./routes/ServiceRoutes/Venue'));
app.use('/api/catering', require('./routes/ServiceRoutes/Catering'));
app.use('/api/florist', require('./routes/ServiceRoutes/Florist'));
app.use('/api/decoration', require('./routes/ServiceRoutes/Decoration'));
app.use('/api/photography', require('./routes/ServiceRoutes/Photography'));
app.use('/api/makeup', require('./routes/ServiceRoutes/Makeup'));
app.use('/api/car-rental', require('./routes/ServiceRoutes/CarRental'));
app.use('/api/religious-officiant', require('./routes/ServiceRoutes/ReligiousOfficiant'));
app.use('/api/delivery-partner', require('./routes/ServiceRoutes/DeliveryPartner'));
app.use('/api/music-entertainment', require('./routes/ServiceRoutes/MusicEntertainment'));
app.use('/api/bawarchi', require('./routes/ServiceRoutes/Bawarchi'));

const PORT = process.env.PORT || 5002;

app.listen(PORT, () => {
    console.log(`Vendor Portal Server is running on port ${PORT}`);
});
