// Express server setup for OpenBazar MVP
// Upgrade: Add HTTPS, strict CORS config, logging, monitoring, etc.
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const rateLimit = require('express-rate-limit');
let compression = null;
try {
  // Optional dependency: improves perf but shouldn't hard-crash local setups.
  // Install via: npm i compression
  compression = require('compression');
} catch {
  compression = null;
}
const path = require('path');

dotenv.config();

// ── Startup validation: fail fast, never listen without these ──────────────
// JWT_SECRET is required in every environment (auth cannot work without it).
// MONGO_URI is required in production; in development a missing MONGO_URI
// only warns and the existing reconnect loop below keeps retrying.
if (!process.env.JWT_SECRET) {
  console.error('[Startup] FATAL: JWT_SECRET is not set. Refusing to start.');
  process.exit(1);
}
if (!process.env.MONGO_URI) {
  if (process.env.NODE_ENV === 'production') {
    console.error('[Startup] FATAL: MONGO_URI is not set in production. Refusing to start.');
    process.exit(1);
  }
  console.warn('[Startup] WARNING: MONGO_URI is not set. MongoDB connection will keep retrying.');
}

const app = express();

// Basic hardening / perf
app.disable('x-powered-by');
// Trust the first proxy (Render / Vercel) so req.ip is the real client IP.
// Required for the rate limiters below to key per client instead of per proxy.
app.set('trust proxy', 1);
if (compression) app.use(compression());

// Exact origins only. Localhost is allowed ONLY outside production (local
// dev). No wildcards (*.onrender.com / *.vercel.app) and no substring checks:
// origin.includes('localhost') also matched attacker domains such as
// https://evil-localhost.attacker.com.
const allowedOrigins = [
  'https://open-bazar.me',
  'https://www.open-bazar.me',
  'https://openbazar.onrender.com',
  ...(process.env.NODE_ENV === 'production'
    ? []
    : ['http://localhost:3000', 'http://localhost:5000'])
];

const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);

    return allowedOrigins.includes(origin)
      ? callback(null, true)
      : callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  optionsSuccessStatus: 200,
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json());

// Ensure uploads directories exist
const uploadDirs = [
  path.join(__dirname, 'uploads'),
  path.join(__dirname, 'uploads', 'products'),
  path.join(__dirname, 'uploads', 'seller-verification'),
  // Private seller-verification files: served only via the authenticated
  // /api/verification-files route, never from the public static root.
  path.join(__dirname, 'uploads-private', 'seller-verification')
];
uploadDirs.forEach(dir => {
  if (!require('fs').existsSync(dir)) {
    require('fs').mkdirSync(dir, { recursive: true });
  }
});

// Cache static uploads (product photos, seller verification docs, etc.)
// NOTE: we avoid `immutable` because filenames may be reused/overwritten.
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
  maxAge: '7d',
  etag: true,
}));

// Lightweight caching for public GET endpoints that are safe to cache briefly.
app.use((req, res, next) => {
  if (req.method !== 'GET') return next();

  const p = req.path || '';

  // Product lists / suggestions can be cached shortly to reduce repeat load.
  if (p.startsWith('/api/products') || p.startsWith('/api/dashboard/flash-sale')) {
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=300');
  }

  return next();
});

// Basic rate limiting
const limiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ message: 'Too many requests. Please try again later.' });
  }
});
app.use(limiter);

// Strict per-route limiters for auth abuse surfaces. Keyed by client IP
// (see `trust proxy` above). These run before the auth router is mounted.
const authRateLimitHandler = (message) => (req, res) => {
  res.status(429).json({ message });
};
const loginLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: authRateLimitHandler('Too many login attempts. Please try again later.')
});
const otpVerifyLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: authRateLimitHandler('Too many verification attempts. Please try again later.')
});
const forgotPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  handler: authRateLimitHandler('Too many password-reset requests. Please try again later.')
});
app.use('/api/auth/login', loginLimiter);
app.use('/api/auth/verify-otp', otpVerifyLimiter);
app.use('/api/auth/phone/verify', otpVerifyLimiter);
app.use('/api/auth/google/phone/verify', otpVerifyLimiter);
app.use('/api/auth/forgot-password', forgotPasswordLimiter);

// Connect to MongoDB with retry logic
const User = require('./models/User');
const bcrypt = require('bcryptjs');

const setupAdmin = async () => {
  try {
    const adminEmail = process.env.ADMIN_EMAIL;
    const adminPassword = process.env.ADMIN_PASSWORD;

    if (!adminEmail || !adminPassword) return; // Silent skip if no admin configured

    const existing = await User.findOne({ email: adminEmail });
    if (existing) {
      // Create-only seeding: never reset an existing admin's password on boot
      // (the old `admin.password !== hashedPassword` check was always true,
      // because bcrypt salts every hash) and never promote an ordinary user
      // to admin just because the email matches.
      if (existing.role !== 'admin') {
        console.log(`[Setup] Skipping admin seed: ${adminEmail} already exists as a non-admin user.`);
      } else {
        console.log(`[Setup] Admin account already present for ${adminEmail}`);
      }
      return;
    }

    const hashedPassword = await bcrypt.hash(adminPassword, 10);
    const admin = new User({
      name: 'System Admin',
      email: adminEmail,
      phone: '0000000000',
      password: hashedPassword,
      role: 'admin',
      isVerified: true,
      isBlocked: false
    });
    await admin.save();
    console.log(`[Setup] Admin account generated for ${adminEmail}`);
  } catch (err) {
    console.error('[Setup] Failed to seed admin:', err.message);
  }
};

const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, {
      serverSelectionTimeoutMS: 5000
    });
    console.log('MongoDB connected');
    await setupAdmin();
  } catch (err) {
    console.error('MongoDB connection error:', err);
    console.log('Retrying gracefully in 5 seconds...');
    setTimeout(connectDB, 5000);
  }
};
connectDB();

// Auth routes
app.use('/api/auth', require('./routes/auth'));

// Authenticated seller-verification files (private dir; NOT under /uploads).
app.use('/api/verification-files', require('./routes/verificationFiles'));

// Product routes
app.use('/api/products', require('./routes/product'));

// Coupon routes
app.use('/api/coupons', require('./routes/coupon'));

// OpenBazar Coins (loyalty points) routes - Phase 4
app.use('/api/points', require('./routes/points'));

// Order routes
app.use('/api/orders', require('./routes/order'));

// Return / refund routes (Phase 3)
app.use('/api/returns', require('./routes/return'));

// Seller payout records (Phase 3) — manual records only, no money moves here.
app.use('/api/payouts', require('./routes/payout'));

// Fraud-check tool route (admin/seller only, no order created).
app.use('/api/fraud-check', require('./routes/fraudCheck'));

// Public contact form (rate-limited inside the route module).
app.use('/api/contact', require('./routes/contact'));

// Payment routes
app.use('/api/payments', require('./routes/payment'));

// Dashboard routes
app.use('/api/dashboard', require('./routes/dashboard'));

// Flash Sale Application routes
app.use('/api/flash-sale', require('./routes/flashSale'));

// Invoice route
app.use('/api/invoice', require('./routes/invoice'));

app.get('/', (req, res) => res.send('OpenBazar API running'));

// Global Error Handler
app.use((err, req, res, next) => {
  console.error(`[Global Error]: ${err.message}`, err.stack);
  res.status(err.status || 500).json({
    success: false,
    message: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message,
  });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
