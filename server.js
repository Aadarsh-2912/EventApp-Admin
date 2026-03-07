const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

// Initialize Express App
const app = express();

// Global Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Initialize Firebase (using the config from vendor-reg as primary source)
// This will initialize the admin SDK globally.
const { initFirebase } = require('./vendor-reg/config/firebase');
initFirebase();

console.log('--- Unified EventApp Backend Services Starting ---');

// --- 1. VENDOR REGISTRATION & AUTH (formerly vendor-reg) ---
// Mounted at: /api/reg
try {
    const regVendorRoutes = require('./vendor-reg/routes/vendorRoutes');
    const regAuthRoutes = require('./vendor-reg/routes/authRoutes');
    const regProtectedRoutes = require('./vendor-reg/routes/protectedRoutes');

    app.use('/api/reg/vendors', regVendorRoutes);
    app.use('/api/reg/auth', regAuthRoutes);
    app.use('/api/reg', regProtectedRoutes);
    console.log('[Service] Vendor Registration routes loaded at /api/reg');
} catch (err) {
    console.error('[Error] Failed to load Vendor Registration routes:', err.message);
}

// --- 2. USER/CUSTOMER APIS (formerly user-apis) ---
// Mounted at: /api/user
try {
    const userUserRoutes = require('./user-apis/routes/userRoutes');
    const userBookingRoutes = require('./user-apis/routes/bookingRoutes');
    const userVendorRoutes = require('./user-apis/routes/vendorRoutes');
    const userAuthRoutes = require('./user-apis/routes/authRoutes');

    app.use('/api/user/users', userUserRoutes);
    app.use('/api/user/auth', userAuthRoutes);
    app.use('/api/user/bookings', userBookingRoutes);
    app.use('/api/user/vendors', userVendorRoutes);
    console.log('[Service] User API routes loaded at /api/user');
} catch (err) {
    console.error('[Error] Failed to load User API routes:', err.message);
}

// --- 3. VENDOR PORTAL APIS (formerly vendor-portal) ---
// Mounted at: /api/portal
try {
    const portalBookingRoutes = require('./vendor-portal/routes/bookingRoutes');
    const portalOfferRoutes = require('./vendor-portal/routes/offerRoutes');
    const portalVendorRoutes = require('./vendor-portal/routes/vendorRoutes');

    app.use('/api/portal/bookings', portalBookingRoutes);
    app.use('/api/portal/offers', portalOfferRoutes);
    app.use('/api/portal/vendor', portalVendorRoutes);

    // Dynamic load of Service Routes for Portal
    const services = [
        ['invitation-cards', 'InvitationCard'],
        ['venues', 'Venue'],
        ['catering', 'Catering'],
        ['florist', 'Florist'],
        ['decoration', 'Decoration'],
        ['photography', 'Photography'],
        ['makeup', 'Makeup'],
        ['car-rental', 'CarRental'],
        ['religious-officiant', 'ReligiousOfficiant'],
        ['delivery-partner', 'DeliveryPartner'],
        ['music-entertainment', 'MusicEntertainment'],
        ['bawarchi', 'Bawarchi']
    ];

    services.forEach(([pathName, fileName]) => {
        try {
            app.use(`/api/portal/${pathName}`, require(`./vendor-portal/routes/ServiceRoutes/${fileName}`));
        } catch (err) {
            console.warn(`[Warning] Could not load service route: ${fileName}`);
        }
    });

    console.log('[Service] Vendor Portal routes loaded at /api/portal');
} catch (err) {
    console.error('[Error] Failed to load Vendor Portal routes:', err.message);
}

// --- 4. ADMIN APIS ---
// Mounted at: /api/admin
try {
    const adminVendorRoutes = require('./admin/routes/vendorRoutes');
    app.use('/api/admin/vendors', adminVendorRoutes);
    console.log('[Service] Admin routes loaded at /api/admin');
} catch (err) {
    console.error('[Error] Failed to load Admin routes:', err.message);
}

// Basic health check
app.get('/health', (req, res) => {
    res.json({
        status: 'OK',
        message: 'Unified EventApp Backend is healthy',
        version: 'v2-with-logging',
        timestamp: new Date().toISOString()
    });
});

// Root route
app.get('/', (req, res) => {
    res.json({
        message: 'Welcome to EventApp Unified API',
        services: ['/api/reg', '/api/user', '/api/portal']
    });
});

// DEBUG: Check database state
app.get('/debug/last-bookings', async (req, res) => {
    try {
        const admin = require('firebase-admin');
        const db = admin.firestore();
        const snapshot = await db.collection('bookings')
            .orderBy('createdAt', 'desc')
            .limit(5)
            .get();

        const bookings = snapshot.docs.map(doc => ({
            id: doc.id,
            vendorId: doc.data().vendorId,
            vendorIds: doc.data().vendorIds,
            userId: doc.data().userId,
            createdAt: doc.data().createdAt
        }));

        res.json({ count: bookings.length, bookings });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Start Server
const PORT = process.env.PORT || 8000;
app.listen(PORT, () => {
    console.log(`\x1b[32m%s\x1b[0m`, `✔ Unified Server is running on port ${PORT}`);
    console.log(`\x1b[36m%s\x1b[0m`, `Registry: http://localhost:${PORT}/api/reg`);
    console.log(`\x1b[35m%s\x1b[0m`, `User App: http://localhost:${PORT}/api/user`);
    console.log(`\x1b[34m%s\x1b[0m`, `Portal:   http://localhost:${PORT}/api/portal`);
});
