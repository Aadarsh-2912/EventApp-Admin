const { getFirestore } = require('../../config/firebase');
const db = getFirestore();

/**
 * Get current admin setting values. Defaults provided if no doc exists.
 */
exports.getSettings = async (req, res) => {
    try {
        const doc = await db.collection('adminSettings').doc('general').get();
        if (!doc.exists) {
            // Default initial settings
            const defaults = {
                language: 'English',
                timezone: 'Asia/Kolkata',
                displayMode: 'Light',
                notificationEmail: true,
                notificationSms: false
            };
            return res.status(200).json({ status: 'success', data: defaults });
        }
        return res.status(200).json({ status: 'success', data: doc.data() });
    } catch (error) {
        console.error('getSettings error:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};

/**
 * Update general admin settings.
 */
exports.updateSettings = async (req, res) => {
    try {
        const payload = req.body;
        // Basic validation / cleaning
        const updateData = {};
        if (payload.language) updateData.language = payload.language;
        if (payload.timezone) updateData.timezone = payload.timezone;
        if (payload.displayMode) updateData.displayMode = payload.displayMode;
        if (typeof payload.notificationEmail === 'boolean') updateData.notificationEmail = payload.notificationEmail;
        if (typeof payload.notificationSms === 'boolean') updateData.notificationSms = payload.notificationSms;

        await db.collection('adminSettings').doc('general').set(updateData, { merge: true });

        return res.status(200).json({
            status: 'success',
            message: 'Settings updated successfully',
            data: updateData
        });
    } catch (error) {
        console.error('updateSettings error:', error);
        res.status(500).json({ status: 'error', message: error.message });
    }
};
