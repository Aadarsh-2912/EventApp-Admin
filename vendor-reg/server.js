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
const userRoutes = require('./routes/userRoutes');
const protectedRoutes = require('./routes/protectedRoutes');
const authRoutes = require('./routes/authRoutes');
const invitationCardRoutes = require('./routes/ServiceRoutes/InvitationCard');
const venueRoutes = require('./routes/ServiceRoutes/Venue');
const cateringRoutes = require('./routes/ServiceRoutes/Catering');
const floristRoutes = require('./routes/ServiceRoutes/Florist');
const decorationRoutes = require('./routes/ServiceRoutes/Decoration');
const photographyRoutes = require('./routes/ServiceRoutes/Photography');
const makeupRoutes = require('./routes/ServiceRoutes/Makeup');
const carRentalRoutes = require('./routes/ServiceRoutes/CarRental');
const religiousOfficiantRoutes = require('./routes/ServiceRoutes/ReligiousOfficiant');
const deliveryPartnerRoutes = require('./routes/ServiceRoutes/DeliveryPartner');
const musicEntertainmentRoutes = require('./routes/ServiceRoutes/MusicEntertainment');
const bawarchiRoutes = require('./routes/ServiceRoutes/Bawarchi');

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
app.use('/api/users', userRoutes);
app.use('/api', protectedRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/invitation-cards', invitationCardRoutes);
app.use('/api/venues', venueRoutes);
app.use('/api/catering', cateringRoutes);
app.use('/api/florist', floristRoutes);
app.use('/api/decoration', decorationRoutes);
app.use('/api/photography', photographyRoutes);
app.use('/api/makeup', makeupRoutes);
app.use('/api/car-rental', carRentalRoutes);
app.use('/api/religious-officiant', religiousOfficiantRoutes);
app.use('/api/delivery-partner', deliveryPartnerRoutes);
app.use('/api/music-entertainment', musicEntertainmentRoutes);
app.use('/api/bawarchi', bawarchiRoutes);

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});

