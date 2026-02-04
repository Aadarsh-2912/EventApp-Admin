const { getAuth } = require('../config/firebase');

module.exports = async (req, res, next) => {
    try {
        const auth = getAuth();
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({
                error: 'Unauthorized. Missing or invalid Authorization header',
            });
        }

        const idToken = authHeader.split('Bearer ')[1].trim();

        // Allow bypassing token verification for testing
        if (process.env.TEST_BEARER_TOKEN && idToken === process.env.TEST_BEARER_TOKEN) {
            req.user = { uid: 'test-user-id', email: 'test@example.com', role: 'user' };
            return next();
        }

        // Verify Firebase ID Token
        const decodedToken = await auth.verifyIdToken(idToken);

        // Attach decoded token data to request
        req.user = decodedToken;

        next();
    } catch (error) {
        console.error('Error verifying Firebase token:', error.message);
        return res.status(401).json({
            error: 'Invalid or expired token',
        });
    }
};
