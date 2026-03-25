const { sendNotification } = require('./socket');

/**
 * Predefined notification scenarios for testing
 * Each scenario maps to a real-world event that triggers a push notification
 */
const NOTIFICATION_SCENARIOS = {
    // --- USER scenarios ---
    BOOKING_CONFIRMED: (name) => ({
        title: '✅ Booking Confirmed',
        message: `Your booking with ${name || 'the vendor'} has been confirmed!`
    }),
    BOOKING_CANCELLED: (name) => ({
        title: '❌ Booking Cancelled',
        message: `Your booking with ${name || 'the vendor'} has been cancelled.`
    }),
    PAYMENT_SUCCESS: (amount) => ({
        title: '💳 Payment Successful',
        message: `Your payment of ₹${amount || '0'} was received successfully.`
    }),
    NEW_OFFER: (vendorName) => ({
        title: '🎉 New Offer Available',
        message: `${vendorName || 'A vendor'} has posted a special offer just for you!`
    }),

    // --- VENDOR scenarios ---
    NEW_BOOKING_REQUEST: (userName) => ({
        title: '📅 New Booking Request',
        message: `${userName || 'A customer'} has submitted a booking request.`
    }),
    PAYMENT_RECEIVED: (amount) => ({
        title: '💰 Payment Received',
        message: `You received a payment of ₹${amount || '0'}.`
    }),
    ADVERTISE_ACTIVATED: () => ({
        title: '📢 Advertisement Activated',
        message: 'Your advertisement is now live on the platform!'
    }),
    BOOKING_CANCELLED_BY_USER: (userName) => ({
        title: '🚫 Booking Cancelled',
        message: `${userName || 'A customer'} has cancelled their booking.`
    }),
};

/**
 * POST /api/user/test-notification
 * POST /api/portal/vendor/test-notification
 * 
 * Body:
 * {
 *   "type": "BOOKING_CONFIRMED",
 *   "param": "Vendor Name or Amount"  // optional context
 * }
 */
const sendTestNotification = async (req, res) => {
    try {
        const { uid } = req.user;
        const { type, param } = req.body;

        if (!type) {
            return res.status(400).json({
                status: 'error',
                message: 'Missing notification type.',
                availableTypes: Object.keys(NOTIFICATION_SCENARIOS)
            });
        }

        const scenarioFn = NOTIFICATION_SCENARIOS[type.toUpperCase()];
        if (!scenarioFn) {
            return res.status(400).json({
                status: 'error',
                message: `Unknown notification type: "${type}"`,
                availableTypes: Object.keys(NOTIFICATION_SCENARIOS)
            });
        }

        const notificationData = scenarioFn(param);

        await sendNotification(uid, type.toUpperCase(), {
            ...notificationData,
            payload: { testMode: 'true', type }
        });

        res.json({
            status: 'success',
            message: `Test notification "${type}" triggered for uid: ${uid}`,
            preview: notificationData
        });

    } catch (error) {
        console.error('[Test Notification Error]', error.message);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

module.exports = { sendTestNotification, NOTIFICATION_SCENARIOS };
