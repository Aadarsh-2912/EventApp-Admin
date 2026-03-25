const { getMessaging, getFirestore } = require('../config/firebase');

const sendNotification = async (uid, type, data) => {
    try {
        const db = getFirestore();
        const messaging = getMessaging();

        let userDoc = await db.collection('users').doc(uid).get();
        if (!userDoc.exists) {
            userDoc = await db.collection('vendors').doc(uid).get();
        }

        if (!userDoc.exists || !userDoc.data().fcmToken) {
            console.warn(`[FCM] No FCM token found for user ${uid}. Skipping notification.`);
            return;
        }

        const fcmToken = userDoc.data().fcmToken;

        const message = {
            notification: {
                title: data.title || 'New Notification',
                body: data.message || '',
            },
            data: {
                type,
                clickAction: 'FLUTTER_NOTIFICATION_CLICK',
                timestamp: new Date().toISOString(),
                ...data.payload
            },
            token: fcmToken
        };

        const response = await messaging.send(message);
        console.log(`[FCM] Successfully sent message to ${uid}:`, response);

    } catch (error) {
        console.error(`[FCM] Error sending notification to ${uid}:`, error.message);
    }
};

const broadcastNotification = async (type, data) => {
    try {
        const messaging = getMessaging();

        const message = {
            notification: {
                title: data.title || 'New Announcement',
                body: data.message || '',
            },
            data: {
                type,
                timestamp: new Date().toISOString(),
                ...data.payload
            },
            topic: 'all_devices'
        };

        const response = await messaging.send(message);
        console.log(`[FCM] Successfully broadcasted to topic 'all_devices':`, response);

    } catch (error) {
        console.error(`[FCM] Error broadcasting notification:`, error.message);
    }
};

const initSocket = () => { console.log('Sockets disabled - Migrated to FCM'); };
const getIO = () => { return null; };

module.exports = { initSocket, getIO, sendNotification, broadcastNotification };
