const express = require('express');
const http = require('http');
const cors = require('cors');
const path = require('path');
const { initSocket } = require('./utils/socket');
require('dotenv').config();

// Initialize Express App
const app = express();

// Global Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Initialize Firebase (Unified root configuration)
const { initFirebase } = require('./config/firebase');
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
const userUserRoutes = require('./user-apis/routes/userRoutes');
const userBookingRoutes = require('./user-apis/routes/bookingRoutes');
const userTastingRoutes = require('./user-apis/routes/tastingRoutes');
const userVendorRoutes = require('./user-apis/routes/vendorRoutes');

console.log('Mounting User API routes...');
app.use('/api/user', userUserRoutes);
app.use('/api/user/bookings', userBookingRoutes);
app.use('/api/user/tasting', userTastingRoutes);
app.use('/api/user/vendors', userVendorRoutes);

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
    const { adminAuthMiddleware } = require('./admin/middlewares/adminAuth');
    const adminAuthRoutes = require('./admin/routes/authRoutes');
    const adminVendorRoutes = require('./admin/routes/vendorRoutes');
    const adminDashboardRoutes = require('./admin/routes/dashboardRoutes');
    const adminBookingRoutes = require('./admin/routes/bookingRoutes');
    const adminCustomerRoutes = require('./admin/routes/customerRoutes');
    const adminSettingsRoutes = require('./admin/routes/settingsRoutes');
    const adminOfferRoutes = require('./admin/routes/offerRoutes');

    // Public admin auth routes
    app.use('/api/admin/auth', adminAuthRoutes);

    // Protected admin data routes
    app.use('/api/admin/vendors', adminAuthMiddleware, adminVendorRoutes);
    app.use('/api/admin/dashboard', adminAuthMiddleware, adminDashboardRoutes);
    app.use('/api/admin/bookings', adminAuthMiddleware, adminBookingRoutes);
    app.use('/api/admin/customers', adminAuthMiddleware, adminCustomerRoutes);
    app.use('/api/admin/settings', adminAuthMiddleware, adminSettingsRoutes);
    app.use('/api/admin/offers', adminAuthMiddleware, adminOfferRoutes);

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
        services: ['/api/reg', '/api/user', '/api/portal', '/api/admin']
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
const server = http.createServer(app);

// Initialize Socket.io
initSocket(server);

server.listen(PORT, () => {
    console.log(`\x1b[32m%s\x1b[0m`, `✔ Unified Server is running on port ${PORT}`);
    console.log(`\x1b[36m%s\x1b[0m`, `Registry: http://localhost:${PORT}/api/reg`);
    console.log(`\x1b[35m%s\x1b[0m`, `User App: http://localhost:${PORT}/api/user`);
    console.log(`\x1b[34m%s\x1b[0m`, `Portal:   http://localhost:${PORT}/api/portal`);
    console.log(`\x1b[33m%s\x1b[0m`, `Admin:    http://localhost:${PORT}/api/admin`);
});
