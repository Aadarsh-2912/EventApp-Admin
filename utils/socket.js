const { Server } = require('socket.io');

let io;

const initSocket = (server) => {
    io = new Server(server, {
        cors: {
            origin: "*", // Adjust as needed for security
            methods: ["GET", "POST"]
        }
    });

    io.on('connection', (socket) => {
        console.log('User connected to notifications:', socket.id);

        // Join a room based on userId (uid)
        socket.on('join', (uid) => {
            if (uid) {
                socket.join(uid);
                console.log(`Socket ${socket.id} joined room: ${uid}`);
            }
        });

        socket.on('disconnect', () => {
            console.log('User disconnected:', socket.id);
        });
    });

    return io;
};

const getIO = () => {
    if (!io) {
        throw new Error("Socket.io not initialized!");
    }
    return io;
};

/**
 * Send a notification to a specific user (vendor or user)
 * @param {string} uid - User ID (Firebase UID)
 * @param {string} type - Notification Type (e.g., 'BOOKING_CREATED')
 * @param {object} data - Notification details
 */
const sendNotification = (uid, type, data) => {
    if (io) {
        io.to(uid).emit('notification', {
            type,
            title: data.title || 'New Notification',
            message: data.message || '',
            imageUrl: data.imageUrl || null,
            payload: data,
            timestamp: new Date().toISOString()
        });
        console.log(`Notification sent to ${uid}: ${type}`);
    }
};

/**
 * Broadcast notification to ALL connected users
 */
const broadcastNotification = (type, data) => {
    if (io) {
        io.emit('notification', {
            type,
            title: data.title || 'New Announcement',
            message: data.message || '',
            imageUrl: data.imageUrl || null,
            payload: data,
            timestamp: new Date().toISOString()
        });
        console.log(`Broadcasted notification: ${type}`);
    }
};

module.exports = { initSocket, getIO, sendNotification, broadcastNotification };
