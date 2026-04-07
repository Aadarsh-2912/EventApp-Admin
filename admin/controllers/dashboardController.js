const { getFirestore } = require('../../vendor-reg/config/firebase');

const db = getFirestore();

const parseToDate = (value) => {
    if (!value) return null;
    if (typeof value.toDate === 'function') return value.toDate();
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
};

const isInMonth = (d, year, monthIndex) => {
    if (!d) return false;
    return d.getFullYear() === year && d.getMonth() === monthIndex;
};

const monthLabel = (year, monthIndex) =>
    new Date(year, monthIndex, 1).toLocaleString('en-US', { month: 'short' });

const asBool = (v) => {
    if (v === true) return true;
    if (v === false) return false;
    if (typeof v === 'string') {
        const t = v.trim().toLowerCase();
        if (t === 'true' || t === '1' || t === 'yes') return true;
        if (t === 'false' || t === '0' || t === 'no') return false;
    }
    if (typeof v === 'number') return v === 1;
    return false;
};

const formatDisplayDate = (isoDateStr) => {
    if (!isoDateStr || typeof isoDateStr !== 'string') return null;
    const [y, m, day] = isoDateStr.split('-').map(Number);
    if (!y || !m || !day) return isoDateStr;
    const d = new Date(y, m - 1, day);
    return d.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
};

const shortBookingId = (id) => {
    if (!id || id.length < 8) return id;
    return `${id.slice(0, 3)}-${id.slice(3, 6)}-${id.slice(6, 8)}`;
};

const extractLocation = (booking) => {
    const key = Object.keys(booking).find((k) => k.endsWith('Details'));
    if (!key || !booking[key]) return null;
    const det = booking[key];
    return (
        det.venueAddress ||
        det.address ||
        det.deliveryAddress ||
        (det.businessAddress && det.businessAddress.address) ||
        det.venueName ||
        null
    );
};

const {
    groupFutureByBookingGroup,
    flattenUpcomingRows,
    resolveVendorName
} = require('../utils/upcomingBookingsTable');

/**
 * GET /api/admin/dashboard/stats
 */
const getDashboardStats = async (req, res) => {
    try {
        const [bookingsSnap, usersSnap, vendorsSnap] = await Promise.all([
            db.collection('bookings').get(),
            db.collection('users').get(),
            db.collection('vendors').get()
        ]);

        const now = new Date();
        const curY = now.getFullYear();
        const curM = now.getMonth();
        const prev = new Date(curY, curM - 1, 1);
        const prevY = prev.getFullYear();
        const prevM = prev.getMonth();

        let totalRevenue = 0;
        let bookingsThisMonth = 0;
        let bookingsPrevMonth = 0;
        let revenueThisMonth = 0;
        let revenuePrevMonth = 0;

        bookingsSnap.forEach((doc) => {
            const data = doc.data();
            const amount = Number(data.pricing?.totalAmount || 0);
            totalRevenue += amount;

            const created = parseToDate(data.createdAt);
            if (isInMonth(created, curY, curM)) {
                bookingsThisMonth += 1;
                revenueThisMonth += amount;
            }
            if (isInMonth(created, prevY, prevM)) {
                bookingsPrevMonth += 1;
                revenuePrevMonth += amount;
            }
        });

        let usersThisMonth = 0;
        let usersPrevMonth = 0;
        usersSnap.forEach((doc) => {
            const created = parseToDate(doc.data().createdAt);
            if (isInMonth(created, curY, curM)) usersThisMonth += 1;
            if (isInMonth(created, prevY, prevM)) usersPrevMonth += 1;
        });

        let activeVendors = 0;
        let vendorsThisMonth = 0;
        let vendorsPrevMonth = 0;
        vendorsSnap.forEach((doc) => {
            const data = doc.data();
            const created = parseToDate(data.createdAt);
            if (isInMonth(created, curY, curM)) vendorsThisMonth += 1;
            if (isInMonth(created, prevY, prevM)) vendorsPrevMonth += 1;
        });
        // "Active Vendors" on the dashboard means total vendors in the vendors collection.
        activeVendors = vendorsSnap.size;

        const pct = (cur, prevVal) => {
            if (prevVal === 0) return cur === 0 ? 0 : 100;
            return Math.round(((cur - prevVal) / prevVal) * 1000) / 10;
        };

        res.json({
            status: 'success',
            data: {
                totalBookings: bookingsSnap.size,
                bookingsGrowthPercent: pct(bookingsThisMonth, bookingsPrevMonth),
                activeCustomers: usersSnap.size,
                customersGrowthPercent: pct(usersThisMonth, usersPrevMonth),
                activeVendors,
                vendorsGrowthPercent: pct(vendorsThisMonth, vendorsPrevMonth),
                totalRevenue,
                currency: 'INR',
                revenueGrowthPercent: pct(revenueThisMonth, revenuePrevMonth),
                period: {
                    currentMonthLabel: `${monthLabel(curY, curM)} ${curY}`,
                    previousMonthLabel: `${monthLabel(prevY, prevM)} ${prevY}`
                }
            }
        });
    } catch (error) {
        console.error('Admin dashboard stats failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to load dashboard stats',
            error: error.message
        });
    }
};

/**
 * GET /api/admin/dashboard/booking-trend?months=6
 * Counts bookings per calendar month by createdAt (new bookings in that month).
 */
const getBookingTrend = async (req, res) => {
    try {
        const months = Math.min(Math.max(parseInt(req.query.months, 10) || 6, 1), 24);
        const now = new Date();
        const series = [];

        for (let i = months - 1; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            series.push({
                year: d.getFullYear(),
                monthIndex: d.getMonth(),
                label: `${monthLabel(d.getFullYear(), d.getMonth())} ${d.getFullYear()}`,
                count: 0
            });
        }

        const snap = await db.collection('bookings').get();
        snap.forEach((doc) => {
            const created = parseToDate(doc.data().createdAt);
            if (!created) return;
            for (const bucket of series) {
                if (
                    created.getFullYear() === bucket.year &&
                    created.getMonth() === bucket.monthIndex
                ) {
                    bucket.count += 1;
                    break;
                }
            }
        });

        res.json({
            status: 'success',
            data: {
                months,
                series: series.map(({ label, count, year, monthIndex }) => ({
                    label,
                    year,
                    month: monthIndex + 1,
                    count
                }))
            }
        });
    } catch (error) {
        console.error('Admin booking trend failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to load booking trend',
            error: error.message
        });
    }
};

/**
 * GET /api/admin/dashboard/upcoming-bookings?limit=8&offset=0
 * Dashboard "Upcoming Bookings" table: one row per booking line (service).
 * Columns: bookingId, date, customerName, eventType, vendor, service, location.
 */
const getDashboardUpcomingBookings = async (req, res) => {
    try {
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 8, 1), 100);
        const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
        const today = new Date().toISOString().split('T')[0];

        const snap = await db.collection('bookings').get();
        const rows = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
        const groupMap = groupFutureByBookingGroup(rows, today);
        const flat = flattenUpcomingRows(groupMap);

        const total = flat.length;
        const page = flat.slice(offset, offset + limit);

        const userIds = [...new Set(page.map((p) => p.booking.userId).filter(Boolean))];
        const vendorIds = [...new Set(page.map((p) => p.booking.vendorId).filter(Boolean))];

        const [userDocs, vendorDocs] = await Promise.all([
            Promise.all(userIds.map((uid) => db.collection('users').doc(uid).get())),
            Promise.all(vendorIds.map((vid) => db.collection('vendors').doc(vid).get()))
        ]);

        const userNameById = {};
        userDocs.forEach((doc) => {
            if (!doc.exists) return;
            const user = doc.data();
            userNameById[doc.id] = user.name || user.displayName || 'Customer';
        });

        const vendorNameById = {};
        vendorDocs.forEach((doc) => {
            if (!doc.exists) return;
            const vendor = doc.data();
            vendorNameById[doc.id] = vendor.businessName || vendor.name || 'Vendor';
        });

        const data = page.map(({ groupId, booking: b, service }) => ({
            bookingId: shortBookingId(groupId),
            bookingGroupId: groupId,
            rawBookingId: b.id,
            date: b.eventDate,
            dateDisplay: formatDisplayDate(b.eventDate),
            customerName: userNameById[b.userId] || '—',
            eventType: b.eventType || '—',
            vendor: resolveVendorName(b, vendorNameById),
            service,
            location: extractLocation(b) || '—',
            category: b.category || null
        }));

        res.json({
            status: 'success',
            count: data.length,
            total,
            offset,
            limit,
            data
        });
    } catch (error) {
        console.error('Admin dashboard upcoming bookings failed:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to load dashboard upcoming bookings',
            error: error.message
        });
    }
};

module.exports = {
    getDashboardStats,
    getBookingTrend,
    getDashboardUpcomingBookings
};
