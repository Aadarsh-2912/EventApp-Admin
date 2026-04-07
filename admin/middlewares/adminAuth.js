const crypto = require('crypto');

const ADMIN_USER_ID = process.env.ADMIN_USER_ID || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const JWT_SECRET = process.env.JWT_SECRET || 'change-me-in-production';
const TOKEN_TTL_SECONDS = 60 * 60 * 8; // 8 hours

function createToken(userId) {
    const payload = {
        sub: userId,
        role: 'admin',
        exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS
    };

    const payloadJson = JSON.stringify(payload);
    const payloadBase64 = Buffer.from(payloadJson).toString('base64url');
    const signature = crypto
        .createHmac('sha256', JWT_SECRET)
        .update(payloadBase64)
        .digest('base64url');

    return `${payloadBase64}.${signature}`;
}

function verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;

    const [payloadBase64, signature] = parts;
    const expectedSignature = crypto
        .createHmac('sha256', JWT_SECRET)
        .update(payloadBase64)
        .digest('base64url');

    if (signature !== expectedSignature) return null;

    try {
        const payloadJson = Buffer.from(payloadBase64, 'base64url').toString('utf8');
        const payload = JSON.parse(payloadJson);
        if (!payload || payload.role !== 'admin') return null;
        if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) {
            return null;
        }
        return payload;
    } catch {
        return null;
    }
}

// Login handler (POST /api/admin/auth/login)
async function adminLoginHandler(req, res) {
    const { userId, password } = req.body || {};

    if (!userId || !password) {
        return res.status(400).json({ message: 'User ID and password are required.' });
    }

    if (userId !== ADMIN_USER_ID || password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: 'Invalid credentials.' });
    }

    const token = createToken(userId);
    return res.json({
        token,
        user: {
            userId,
            role: 'admin',
            name: 'Admin'
        }
    });
}

// Auth middleware for admin routes
function adminAuthMiddleware(req, res, next) {
    const authHeader = req.headers.authorization || '';
    const [, token] = authHeader.split(' ');

    const payload = verifyToken(token);
    if (!payload) {
        return res.status(401).json({ message: 'Unauthorized: invalid or expired admin token.' });
    }

    req.admin = payload;
    next();
}

// Get current administrator info (GET /api/admin/auth/me)
async function adminMeHandler(req, res) {
    // req.admin should be populated by the middleware
    if (!req.admin) {
        return res.status(401).json({ message: 'No session active' });
    }

    return res.json({
        user: {
            userId: req.admin.sub,
            role: 'admin',
            name: 'Admin'
        }
    });
}

module.exports = {
    adminAuthMiddleware,
    adminLoginHandler,
    adminMeHandler
};

