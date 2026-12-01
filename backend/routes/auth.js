// Auth routes: Register, Login, Role logic, OTP verification
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const Product = require('../models/Product');
const SystemSetting = require('../models/SystemSetting');
const { authenticate, authorize } = require('../middleware/auth');
const { sendEmail, generateOTPTemplate } = require('../utils/emailSender');
const { sendPhoneOtp, normalizeBdPhone, isValidBdPhone } = require('../utils/smsSender');
const { uploadSellerVerification, processVerificationUploads } = require('../middleware/sellerVerificationUpload');

const router = express.Router();

// ── Auth hardening helpers ──────────────────────────────────────────────────
// Never return a raw Mongoose user document: the DTOs below are the only
// shape user data leaves the API in. Passwords, OTPs / OTP hashes, token
// hashes, ID numbers and bank details are never included.
const SENSITIVE_USER_SELECT =
  '-password -otp -otpHash -otpExpiry -otpAttempts ' +
  '-emailVerificationTokenHash -emailVerificationTokenExpiry ' +
  '-phoneOtpHash -phoneOtpExpiresAt -phoneOtpAttempts';

const hashEmailOtp = (otp) => crypto.createHash('sha256').update(String(otp)).digest('hex');

// Email OTPs: max 5 failed attempts across /verify-otp and /reset-password,
// then the code is void and a new one must be requested.
const EMAIL_OTP_MAX_ATTEMPTS = 5;

// JWTs carry tokenVersion so password reset/change invalidates old tokens.
// Expiry stays 7d only because middleware/auth.js enforces this check.
const signAuthToken = (user) =>
  jwt.sign(
    { id: user._id, role: user.role, tokenVersion: user.tokenVersion || 0 },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );

const toPublicUserDTO = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone || '',
  role: user.role,
  storeName: user.sellerApplication?.storeName || '',
  isVerified: Boolean(user.isVerified),
  isBlocked: Boolean(user.isBlocked),
  isSellerVerifiedBadge: Boolean(user.isSellerVerifiedBadge),
  sellerApplicationStatus: user.sellerApplication?.status || 'none',
  sellerVerificationStatus: user.sellerVerification?.badgeStatus || 'unverified',
  createdAt: user.createdAt
});

const toAdminUserDTO = (user) => ({
  ...toPublicUserDTO(user),
  phoneVerified: Boolean(user.phoneVerified)
});

const isSystemAdminUser = (user) => {
  const configuredSystemAdminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!configuredSystemAdminEmail) {
    return user?.role === 'admin';
  }

  return user?.role === 'admin' && String(user?.email || '').trim().toLowerCase() === configuredSystemAdminEmail;
};

const requireSystemAdmin = (req, res, next) => {
  if (!isSystemAdminUser(req.user)) {
    return res.status(403).json({ message: 'Only system admin can create new admin users' });
  }
  return next();
};

const getEmailVerificationArtifacts = () => {
  // crypto.randomInt, not Math.random; only the SHA-256 hash is stored.
  // The plaintext `otp` is returned in-memory only so it can be emailed,
  // and is never stored or logged.
  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = hashEmailOtp(otp);
  const otpExpiry = new Date(Date.now() + 5 * 60 * 1000);

  const verificationToken = crypto.randomBytes(32).toString('hex');
  const emailVerificationTokenHash = crypto
    .createHash('sha256')
    .update(verificationToken)
    .digest('hex');
  const emailVerificationTokenExpiry = new Date(Date.now() + 5 * 60 * 1000);

  return {
    otp,
    otpHash,
    otpExpiry,
    verificationToken,
    emailVerificationTokenHash,
    emailVerificationTokenExpiry
  };
};

const buildEmailVerificationLink = (email, verificationToken) => {
  const frontendBase = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
  return `${frontendBase}/verify-email?email=${encodeURIComponent(email)}&token=${encodeURIComponent(verificationToken)}`;
};

const getPasswordResetOtpArtifacts = () => {
  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = hashEmailOtp(otp);
  const otpExpiry = new Date(Date.now() + 5 * 60 * 1000);

  return {
    otp,
    otpHash,
    otpExpiry
  };
};

const SELLER_VERIFICATION_FEE_KEY = 'sellerVerificationFee';

const getSellerVerificationFee = async () => {
  const setting = await SystemSetting.findOne({ key: SELLER_VERIFICATION_FEE_KEY });
  if (!setting) return 0;
  return Number(setting.valueNumber || 0);
};

const setSellerVerificationFee = async (amount) => {
  const numericAmount = Math.max(0, Number(amount) || 0);
  const setting = await SystemSetting.findOneAndUpdate(
    { key: SELLER_VERIFICATION_FEE_KEY },
    { valueNumber: numericAmount, updatedAt: new Date() },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  return Number(setting.valueNumber || 0);
};

// Register (User or Seller) with OTP
router.post('/register', [
  body('email').isEmail().withMessage('Valid email is required'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('name').notEmpty().withMessage('Name is required')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { name, email, phone, password, role } = req.body;
  if (role && role !== 'user') {
    return res.status(400).json({ message: 'Direct seller registration is disabled. Please register as user and apply for seller.' });
  }

  try {
    let user = await User.findOne({ email });
    if (user && user.isVerified) return res.status(400).json({ message: 'Email already registered and verified' });

    const hash = await bcrypt.hash(password, 10);
    const userRole = 'user';
    const isBlocked = false;
    
    const {
      otp,
      otpHash,
      otpExpiry,
      verificationToken,
      emailVerificationTokenHash,
      emailVerificationTokenExpiry
    } = getEmailVerificationArtifacts();
    const verificationLink = buildEmailVerificationLink(email, verificationToken);
    
    if (user && !user.isVerified) {
      // Overwrite unverified account
      user.name = name;
      user.phone = phone;
      user.password = hash;
      user.role = userRole;
      user.isBlocked = isBlocked;
      user.isSellerVerifiedBadge = false;
      user.sellerApplication = {
        status: 'none',
        realName: '',
        idType: '',
        idNumber: '',
        bankDetails: '',
        phoneNumber: '',
        photoUrl: '',
        faceVerificationUrl: '',
        idDocumentUrl: '',
        submittedAt: null,
        reviewedAt: null,
        reviewNote: ''
      };
      user.sellerVerification = {
        badgeStatus: 'unverified',
        subscriptionFeeAmount: 0,
        tipPaidAmount: 0,
        paymentStatus: 'unpaid',
        transactionRef: '',
        requestedAt: null,
        verifiedAt: null,
        rejectedAt: null,
        reviewedBy: null,
        note: ''
      };
      user.otpHash = otpHash;
      user.otpExpiry = otpExpiry;
      user.otpAttempts = 0;
      user.emailVerificationTokenHash = emailVerificationTokenHash;
      user.emailVerificationTokenExpiry = emailVerificationTokenExpiry;
      await user.save();
    } else {
      user = new User({
        name, email, phone, password: hash,
        role: userRole,
        isBlocked,
        isSellerVerifiedBadge: false,
        otpHash,
        otpExpiry,
        otpAttempts: 0,
        emailVerificationTokenHash,
        emailVerificationTokenExpiry,
        isVerified: false
      });
      await user.save();
    }

    sendEmail(user.email, 'OpenBazar Identity Verification', generateOTPTemplate(otp, verificationLink));
    res.json({ message: 'Registered. Please check your email for the 6-digit OTP verification code.' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Verify via one-time email link
router.get('/verify-email-link', async (req, res) => {
  try {
    const { email, token } = req.query;

    if (!email || !token) {
      return res.status(400).json({ message: 'Email and token are required' });
    }

    const user = await User.findOne({ email: String(email).toLowerCase() });
    if (!user) return res.status(404).json({ message: 'User not found' });
    // Already verified: do NOT issue a fresh JWT here. This endpoint is
    // unauthenticated and the supplied token was never checked, so
    // minting a token would let anyone with an email address sign in
    // as that user. The caller should log in normally instead.
    if (user.isVerified) {
      return res.status(400).json({ message: 'Email already verified. Please log in.' });
    }

    const tokenHash = crypto.createHash('sha256').update(String(token)).digest('hex');
    if (!user.emailVerificationTokenHash || user.emailVerificationTokenHash !== tokenHash) {
      return res.status(400).json({ message: 'Invalid verification link' });
    }
    if (!user.emailVerificationTokenExpiry || new Date() > user.emailVerificationTokenExpiry) {
      return res.status(400).json({ message: 'Verification link expired. Please request a new OTP.' });
    }

    user.isVerified = true;
    user.otpHash = '';
    user.otpExpiry = null;
    user.otpAttempts = 0;
    user.emailVerificationTokenHash = undefined;
    user.emailVerificationTokenExpiry = undefined;
    await user.save();

    const authToken = signAuthToken(user);
    res.json({
      message: 'Email verified successfully',
      token: authToken,
      user: { id: user._id, name: user.name, role: user.role, isSellerVerifiedBadge: Boolean(user.isSellerVerifiedBadge) }
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Verify OTP
router.post('/verify-otp', [
  body('email').isEmail(),
  body('otp').isLength({ min: 6, max: 6 })
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const { email, otp } = req.body;
    const user = await User.findOne({ email });

    if (!user) return res.status(404).json({ message: 'User not found' });
    if (user.isVerified) return res.status(400).json({ message: 'User already verified' });
    if ((user.otpAttempts || 0) >= EMAIL_OTP_MAX_ATTEMPTS) {
      // Too many failed guesses: void the code; a new one must be requested.
      user.otpHash = '';
      user.otpExpiry = null;
      user.otpAttempts = 0;
      await user.save();
      return res.status(429).json({ message: 'Too many failed attempts. Please request a new OTP.' });
    }
    if (!user.otpHash || !user.otpExpiry || new Date() > user.otpExpiry) {
      return res.status(400).json({ message: 'OTP has expired. Please resend.' });
    }
    if (hashEmailOtp(otp) !== user.otpHash) {
      user.otpAttempts = (user.otpAttempts || 0) + 1;
      await user.save();
      const remaining = EMAIL_OTP_MAX_ATTEMPTS - user.otpAttempts;
      return res.status(400).json({
        message: remaining > 0
          ? `Invalid OTP code. ${remaining} attempt${remaining !== 1 ? 's' : ''} left.`
          : 'Too many failed attempts. Please request a new OTP.'
      });
    }

    user.isVerified = true;
    user.otpHash = '';
    user.otpExpiry = null;
    user.otpAttempts = 0;
    user.emailVerificationTokenHash = undefined;
    user.emailVerificationTokenExpiry = undefined;
    await user.save();

    const token = signAuthToken(user);
    res.json({ message: 'Email verified successfully', token, user: { id: user._id, name: user.name, role: user.role, isSellerVerifiedBadge: Boolean(user.isSellerVerifiedBadge) } });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Resend OTP
router.post('/resend-otp', [body('email').isEmail()], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const { email } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (user.isVerified) return res.status(400).json({ message: 'User already verified' });

    // Rate limiting: 1 minute cooldown
    if (user.otpExpiry && (user.otpExpiry.getTime() - Date.now() > 4 * 60 * 1000)) {
      return res.status(429).json({ message: 'Please wait a minute before requesting another OTP.' });
    }

    const {
      otp,
      otpHash,
      otpExpiry,
      verificationToken,
      emailVerificationTokenHash,
      emailVerificationTokenExpiry
    } = getEmailVerificationArtifacts();
    const verificationLink = buildEmailVerificationLink(email, verificationToken);

    user.otpHash = otpHash;
    user.otpExpiry = otpExpiry;
    user.otpAttempts = 0;
    user.emailVerificationTokenHash = emailVerificationTokenHash;
    user.emailVerificationTokenExpiry = emailVerificationTokenExpiry;
    await user.save();

    sendEmail(user.email, 'OpenBazar Identity Verification', generateOTPTemplate(otp, verificationLink));
    res.json({ message: 'A new OTP has been sent' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Password Reset Flow
router.post('/forgot-password', [body('email').isEmail()], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const { email } = req.body;
    const user = await User.findOne({ email: String(email).toLowerCase() });
    if (!user) return res.status(404).json({ message: 'User not found' }); // Don't leak exists for highly secure apps, but fine here
    if (!user.isVerified) return res.status(403).json({ message: 'Please verify your email before resetting password' });

    const { otp, otpHash, otpExpiry } = getPasswordResetOtpArtifacts();
    user.otpHash = otpHash;
    user.otpExpiry = otpExpiry;
    user.otpAttempts = 0;
    await user.save();

    sendEmail(user.email, 'OpenBazar Password Reset', generateOTPTemplate(otp));
    res.json({ message: 'Password reset OTP sent to email' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/reset-password', [
  body('email').isEmail(),
  body('otp').isLength({ min: 6 }),
  body('newPassword').isLength({ min: 6 })
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const { email, otp, newPassword } = req.body;
    const user = await User.findOne({ email: String(email).toLowerCase() });

    if (!user) return res.status(404).json({ message: 'User not found' });
    if (!user.isVerified) return res.status(403).json({ message: 'Please verify your email before resetting password' });
    if ((user.otpAttempts || 0) >= EMAIL_OTP_MAX_ATTEMPTS) {
      user.otpHash = '';
      user.otpExpiry = null;
      user.otpAttempts = 0;
      await user.save();
      return res.status(429).json({ message: 'Too many failed attempts. Please request a new OTP.' });
    }
    if (!user.otpHash || !user.otpExpiry || new Date() > user.otpExpiry) {
      return res.status(400).json({ message: 'OTP Expired' });
    }
    if (hashEmailOtp(otp) !== user.otpHash) {
      user.otpAttempts = (user.otpAttempts || 0) + 1;
      await user.save();
      const remaining = EMAIL_OTP_MAX_ATTEMPTS - user.otpAttempts;
      return res.status(400).json({
        message: remaining > 0
          ? `Invalid OTP. ${remaining} attempt${remaining !== 1 ? 's' : ''} left.`
          : 'Too many failed attempts. Please request a new OTP.'
      });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    // Invalidate all existing JWTs: bump tokenVersion and stamp the change.
    user.passwordChangedAt = new Date();
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.otpHash = '';
    user.otpExpiry = null;
    user.otpAttempts = 0;
    await user.save();

    res.json({ message: 'Password has been reset successfully. You can now login.' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ message: 'Invalid credentials' });
    if (!user.isVerified) return res.status(403).json({ message: 'Email not verified. Please request OTP.' });

    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(400).json({ message: 'Invalid credentials', canResetPassword: true });
    if (user.isBlocked) return res.status(403).json({ message: 'Account blocked or pending approval' });

    // Phone verification is optional - issue standard JWT token directly
    const token = signAuthToken(user);
    res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone || '',
        phoneVerified: Boolean(user.phoneVerified),
        role: user.role,
        isSellerVerifiedBadge: Boolean(user.isSellerVerifiedBadge)
      }
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// ── Google OAuth ─────────────────────────────────────────────────────────────
router.post('/google', async (req, res) => {
  try {
    const { credential } = req.body;
    if (!credential) return res.status(400).json({ message: 'Google credential is required' });

    const googleRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!googleRes.ok) return res.status(401).json({ message: 'Invalid Google token' });
    const payload = await googleRes.json();

    // Fail closed: without a configured GOOGLE_CLIENT_ID the audience
    // cannot be verified, so Google sign-in is unavailable.
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      return res.status(500).json({ message: 'Google sign-in is not configured' });
    }
    if (payload.aud !== clientId) {
      return res.status(401).json({ message: 'Token audience mismatch' });
    }
    const allowedIssuers = ['accounts.google.com', 'https://accounts.google.com'];
    if (!allowedIssuers.includes(payload.iss)) {
      return res.status(401).json({ message: 'Token issuer mismatch' });
    }
    if (!payload.exp || Number(payload.exp) * 1000 <= Date.now()) {
      return res.status(401).json({ message: 'Google token expired' });
    }
    if (!payload.email_verified || payload.email_verified === 'false') {
      return res.status(401).json({ message: 'Google email not verified' });
    }

    const { email, name, sub: googleId } = payload;
    if (!email || !googleId) return res.status(400).json({ message: 'Incomplete Google profile' });

    let user = await User.findOne({ $or: [{ googleId }, { email }] });

    if (user) {
      if (!user.googleId) user.googleId = googleId;
      if (!user.isVerified) user.isVerified = true;
      if (user.isBlocked) return res.status(403).json({ message: 'Account blocked. Contact support.' });
      await user.save();
    } else {
      user = new User({
        name, email, googleId,
        phone: '', password: '',
        role: 'user', isVerified: true,
        isBlocked: false, isSellerVerifiedBadge: false,
        phoneVerified: false,
      });
      await user.save();
    }

    // Phone verification is optional - issue standard JWT token directly
    const token = signAuthToken(user);
    return res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone || '',
        phoneVerified: Boolean(user.phoneVerified),
        role: user.role,
        isSellerVerifiedBadge: Boolean(user.isSellerVerifiedBadge)
      },
    });
  } catch (err) {
    console.error('[Google Auth]', err.message);
    res.status(500).json({ message: 'Google sign-in failed. Please try again.' });
  }
});

// ── Send Phone OTP (Universal & Free Tool Enabled) ───────────────────────────
// POST /api/auth/phone/send-otp (and /google/phone/send-otp alias)
const handleSendPhoneOtp = async (req, res) => {
  try {
    const { setupToken, phone } = req.body;
    let userId = null;

    // Support setupToken OR Authorization header
    if (setupToken) {
      try {
        const decoded = jwt.verify(setupToken, process.env.JWT_SECRET);
        if (!['phone_setup', 'google_phone_setup'].includes(decoded.purpose)) {
          return res.status(401).json({ message: 'Invalid setup token.' });
        }
        userId = decoded.id;
      } catch {
        return res.status(401).json({ message: 'Session expired. Please log in again.' });
      }
    } else if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      try {
        const token = req.headers.authorization.split(' ')[1];
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        userId = decoded.id;
      } catch {
        return res.status(401).json({ message: 'Invalid authorization token.' });
      }
    } else {
      return res.status(400).json({ message: 'Setup token or Authorization is required' });
    }

    const rawPhone = String(phone || '').replace(/\s+/g, '').trim();
    if (!isValidBdPhone(rawPhone)) {
      return res.status(400).json({ message: 'Please enter a valid 11-digit Bangladesh mobile number (e.g. 01712345678).' });
    }

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ message: 'User not found.' });
    if (user.isBlocked) return res.status(403).json({ message: 'Account blocked. Contact support.' });

    // Rate-limit 1 min cooldown
    if (user.phoneOtpExpiresAt) {
      const cooldownEnds = new Date(user.phoneOtpExpiresAt).getTime() - (9 * 60 * 1000);
      if (Date.now() < cooldownEnds) {
        return res.status(429).json({ message: 'Please wait 1 minute before requesting another code.' });
      }
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = crypto.createHash('sha256').update(otp).digest('hex');

    user.phone = rawPhone;
    user.phoneVerified = false;
    user.phoneOtpHash = otpHash;
    user.phoneOtpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    user.phoneOtpAttempts = 0;
    await user.save();

    const smsResult = await sendPhoneOtp(rawPhone, otp);
    if (!smsResult.success) {
      // Never report success when no SMS was delivered (e.g. no gateway
      // configured). The stored OTP stays valid until expiry; the client
      // should tell the user delivery failed instead of "check your phone".
      return res.status(503).json({ message: smsResult.error || 'SMS delivery failed. Please try again later.' });
    }

    res.json({
      success: true,
      message: `Verification code sent to ${smsResult.maskedPhone}`,
      maskedPhone: smsResult.maskedPhone
    });
  } catch (err) {
    console.error('[SendPhoneOTP]', err.message);
    res.status(500).json({ message: err.message || 'Failed to send verification code.' });
  }
};

router.post('/phone/send-otp', handleSendPhoneOtp);
router.post('/google/phone/send-otp', handleSendPhoneOtp);

// ── Verify Phone OTP (Universal & Free Tool Enabled) ─────────────────────────
// POST /api/auth/phone/verify (and /google/phone/verify alias)
const handleVerifyPhoneOtp = async (req, res) => {
  try {
    const { setupToken, phone, otp } = req.body;
    let userId = null;

    if (setupToken) {
      try {
        const decoded = jwt.verify(setupToken, process.env.JWT_SECRET);
        if (!['phone_setup', 'google_phone_setup'].includes(decoded.purpose)) {
          return res.status(401).json({ message: 'Invalid setup token.' });
        }
        userId = decoded.id;
      } catch {
        return res.status(401).json({ message: 'Session expired. Please log in again.' });
      }
    } else if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      try {
        const token = req.headers.authorization.split(' ')[1];
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        userId = decoded.id;
      } catch {
        return res.status(401).json({ message: 'Invalid authorization token.' });
      }
    } else {
      return res.status(400).json({ message: 'Setup token or Authorization is required' });
    }

    const rawPhone = String(phone || '').replace(/\s+/g, '').trim();
    if (!isValidBdPhone(rawPhone)) {
      return res.status(400).json({ message: 'Please enter a valid Bangladesh mobile number.' });
    }

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ message: 'User not found.' });
    if (user.isBlocked) return res.status(403).json({ message: 'Account blocked. Contact support.' });

    if (!user.phoneOtpHash || !user.phoneOtpExpiresAt) {
      return res.status(400).json({ message: 'No verification code found. Please request a code.' });
    }

    if (user.phoneOtpAttempts >= 3) {
      user.phoneOtpHash = '';
      user.phoneOtpExpiresAt = null;
      user.phoneOtpAttempts = 0;
      await user.save();
      return res.status(429).json({ message: 'Too many failed attempts. Please request a new code.' });
    }

    if (new Date() > user.phoneOtpExpiresAt) {
      user.phoneOtpHash = '';
      user.phoneOtpExpiresAt = null;
      user.phoneOtpAttempts = 0;
      await user.save();
      return res.status(400).json({ message: 'This code has expired. Please request a new code.' });
    }

    if (user.phone !== rawPhone) {
      return res.status(400).json({ message: 'Phone number mismatch. Please request a code for this number.' });
    }

    const submittedHash = crypto.createHash('sha256').update(String(otp || '')).digest('hex');
    if (submittedHash !== user.phoneOtpHash) {
      user.phoneOtpAttempts = (user.phoneOtpAttempts || 0) + 1;
      await user.save();
      const remaining = 3 - user.phoneOtpAttempts;
      return res.status(400).json({
        message: remaining > 0
          ? `Invalid code. ${remaining} attempt${remaining !== 1 ? 's' : ''} left.`
          : 'Too many failed attempts. Please request a new code.',
      });
    }

    // Success! Mark phone verified
    user.phoneVerified = true;
    user.phoneOtpHash = '';
    user.phoneOtpExpiresAt = null;
    user.phoneOtpAttempts = 0;
    await user.save();

    const token = signAuthToken(user);
    return res.json({
      success: true,
      message: 'Mobile number verified successfully!',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        phoneVerified: true,
        role: user.role,
        isSellerVerifiedBadge: Boolean(user.isSellerVerifiedBadge)
      },
    });
  } catch (err) {
    console.error('[VerifyPhoneOTP]', err.message);
    res.status(500).json({ message: 'Verification failed. Please try again.' });
  }
};

router.post('/phone/verify', handleVerifyPhoneOtp);
router.post('/google/phone/verify', handleVerifyPhoneOtp);

// Seller onboarding and verification subscription
router.get('/seller-verification-fee', authenticate, async (req, res) => {
  try {
    const fee = await getSellerVerificationFee();
    res.json({ fee });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.get('/seller-status', authenticate, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select(SENSITIVE_USER_SELECT);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const fee = await getSellerVerificationFee();
    res.json({
      role: user.role,
      isSellerVerifiedBadge: Boolean(user.isSellerVerifiedBadge),
      sellerApplication: user.sellerApplication,
      sellerVerification: user.sellerVerification,
      verificationFee: fee
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/seller/apply', authenticate, uploadSellerVerification, [
  body('storeName').notEmpty().withMessage('Store name is required'),
  body('realName').notEmpty().withMessage('Real name is required'),
  body('idType').isIn(['national-id', 'driving-license', 'passport']).withMessage('Valid ID type is required'),
  body('idNumber').notEmpty().withMessage('ID number is required'),
  body('bankDetails').notEmpty().withMessage('Bank details are required'),
  body('phoneNumber').notEmpty().withMessage('Phone number is required')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (user.role === 'admin') return res.status(400).json({ message: 'Admin account cannot apply as seller' });

    await processVerificationUploads(req);

    const idDocument = req.files?.idDocument?.[0];
    const photo = req.files?.photo?.[0];
    const faceVerification = req.files?.faceVerification?.[0];

    // Allow existing sellers to update documents and details
    const isExistingSeller = user.role === 'seller';
    
    // If they aren't already an approved seller, they MUST upload documents
    if (!isExistingSeller && (!idDocument || !photo || !faceVerification)) {
      return res.status(400).json({ message: 'ID document, photo, and face verification photo are required' });
    }

    // Helper to get URL (Cloudinary or relative disk path)
    const toUrl = (file) => {
      if (!file) return null;
      if (file.path && (file.path.startsWith('http://') || file.path.startsWith('https://'))) {
        return file.path;
      }
      // Files live in uploads-private/ and are served ONLY via the
      // authenticated /api/verification-files route (never the public
      // /uploads static root). Cloudinary URLs pass through unchanged.
      return `/api/verification-files/${file.filename}`;
    };

    // Every (re-)application goes back to 'pending' for admin review, even
    // for an existing approved seller submitting new documents. A blocked
    // user stays blocked: applying must never unblock an account.
    user.sellerApplication = {
      ...user.sellerApplication,
      status: 'pending',
      storeName: req.body.storeName,
      realName: req.body.realName,
      idType: req.body.idType,
      idNumber: req.body.idNumber,
      bankDetails: req.body.bankDetails,
      phoneNumber: req.body.phoneNumber,
      photoUrl: photo ? toUrl(photo) : user.sellerApplication.photoUrl,
      faceVerificationUrl: faceVerification ? toUrl(faceVerification) : user.sellerApplication.faceVerificationUrl,
      idDocumentUrl: idDocument ? toUrl(idDocument) : user.sellerApplication.idDocumentUrl,
      submittedAt: new Date(),
      reviewedAt: null,
      reviewNote: ''
    };
    if (isExistingSeller) {
      // Lose the verified badge until an admin re-approves the new
      // documents — flag AND verification record, so the admin queue and
      // the storefront agree the seller is unverified until re-approved.
      // The payment claim itself is kept, so a fee already paid does not
      // have to be paid again to re-verify after document review.
      user.isSellerVerifiedBadge = false;
      if (user.sellerVerification) {
        user.sellerVerification.badgeStatus = 'unverified';
        user.sellerVerification.verifiedAt = null;
      }
    }
    await user.save();

    res.json({ message: isExistingSeller ? 'Seller profile updated successfully. Your application is pending re-approval.' : 'Seller application submitted successfully', sellerApplication: user.sellerApplication });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/seller/verification/request', authenticate, [
  body('tipAmount').isFloat({ min: 0 }).withMessage('Tip amount must be valid'),
  body('transactionRef').notEmpty().withMessage('Transaction reference is required')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (user.role !== 'seller') return res.status(403).json({ message: 'Only sellers can request verified badge' });

    const fee = await getSellerVerificationFee();
    const tipAmount = Number(req.body.tipAmount || 0);
    if (tipAmount < fee) {
      return res.status(400).json({ message: `Subscription tip must be at least ৳${fee.toFixed(2)}` });
    }

    // A typed transactionRef is only a CLAIM, not proof of payment: it goes
    // into the admin manual-check queue as 'pending-review'. An admin must
    // verify the payment and approve it via PUT /admin/sellers/:id/verified-badge
    // (action 'verify'), which is the only path that sets paymentStatus 'paid'.
    user.sellerVerification = {
      badgeStatus: 'pending',
      subscriptionFeeAmount: fee,
      tipPaidAmount: tipAmount,
      paymentStatus: fee === 0 ? 'waived' : 'pending-review',
      transactionRef: String(req.body.transactionRef || '').trim(),
      requestedAt: new Date(),
      verifiedAt: null,
      rejectedAt: null,
      reviewedBy: null,
      note: String(req.body.note || '').trim()
    };
    await user.save();

    res.json({ message: fee === 0 ? 'Verified badge request submitted' : 'Verified badge request submitted for payment review', sellerVerification: user.sellerVerification });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Get current user (explicit DTO — never the raw user document)
router.get('/me', authenticate, (req, res) => {
  res.json(toPublicUserDTO(req.user));
});

// Admin user management
router.post('/admin/create', authenticate, authorize(['admin']), requireSystemAdmin, [
  body('name').notEmpty().withMessage('Name is required'),
  body('email').isEmail().withMessage('Valid email is required'),
  body('phone').notEmpty().withMessage('Phone is required'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '').trim();
    const password = String(req.body.password || '');

    const existing = await User.findOne({ email });
    if (existing) return res.status(400).json({ message: 'Email already registered' });

    const hash = await bcrypt.hash(password, 10);
    const adminUser = new User({
      name,
      email,
      phone,
      password: hash,
      role: 'admin',
      isVerified: true,
      isBlocked: false,
      isSellerVerifiedBadge: false
    });
    await adminUser.save();

    res.status(201).json({
      message: 'New admin created successfully',
      user: {
        id: adminUser._id,
        name: adminUser.name,
        email: adminUser.email,
        phone: adminUser.phone,
        role: adminUser.role,
        isBlocked: adminUser.isBlocked
      }
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.get('/users', authenticate, authorize(['admin']), async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const parsedPage = Math.max(Number(page) || 1, 1);
    const parsedLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);

    const [users, total] = await Promise.all([
      User.find().select(SENSITIVE_USER_SELECT).sort({ createdAt: -1 })
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit),
      User.countDocuments()
    ]);

    // Shape matches the product list pattern ({users, total, page,
    // totalPages}); the admin dashboard's normalizeList already reads
    // payload['users'], so existing callers keep working.
    res.json({
      users: users.map(toAdminUserDTO),
      total,
      page: parsedPage,
      totalPages: Math.ceil(total / parsedLimit)
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.put('/users/:id/block', authenticate, authorize(['admin']), async (req, res) => {
  try {
    const { isBlocked } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    user.isBlocked = Boolean(isBlocked);
    await user.save();

    res.json({
      message: 'User status updated',
      user: { id: user._id, name: user.name, email: user.email, role: user.role, isBlocked: user.isBlocked }
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.get('/admin/seller-applications', authenticate, authorize(['admin']), async (req, res) => {
  try {
    const users = await User.find({
      role: { $ne: 'admin' },
      'sellerApplication.status': { $in: ['pending', 'approved', 'rejected'] }
    }).select(SENSITIVE_USER_SELECT).sort({ 'sellerApplication.submittedAt': -1, createdAt: -1 });

    // Admin review needs the application itself; OTP/token fields stay excluded.
    res.json(users.map((u) => ({ ...toAdminUserDTO(u), sellerApplication: u.sellerApplication })));
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.put('/admin/seller-applications/:id', authenticate, authorize(['admin']), [
  body('status').isIn(['approved', 'rejected']).withMessage('Status must be approved or rejected')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const reviewStatus = req.body.status;
    const reviewNote = String(req.body.reviewNote || '').trim();

    user.sellerApplication.status = reviewStatus;
    user.sellerApplication.reviewedAt = new Date();
    user.sellerApplication.reviewNote = reviewNote;

    if (reviewStatus === 'approved') {
      // Approval grants the seller role ONLY. The verified badge is a
      // separate step (PUT /admin/sellers/:id/verified-badge 'verify')
      // after document review AND verification-fee payment confirmation.
      // Approving an application must never grant the badge.
      user.role = 'seller';
      user.isBlocked = false;
    }

    await user.save();

    res.json({
      message: reviewStatus === 'approved' ? 'Seller application approved' : 'Seller application rejected',
      user: {
        id: user._id,
        role: user.role,
        sellerApplication: user.sellerApplication
      }
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.get('/admin/seller-verification-requests', authenticate, authorize(['admin']), async (req, res) => {
  try {
    const users = await User.find({
      role: { $in: ['seller'] },
      'sellerVerification.badgeStatus': { $in: ['pending', 'verified', 'rejected'] }
    }).select(SENSITIVE_USER_SELECT).sort({ 'sellerVerification.requestedAt': -1, createdAt: -1 });

    // This is the manual-check queue for 'pending-review' payment claims:
    // badgeStatus 'pending' + paymentStatus 'pending-review' means an admin
    // still has to verify the transaction before approving the badge.
    res.json(users.map((u) => ({ ...toAdminUserDTO(u), sellerVerification: u.sellerVerification })));
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.get('/admin/seller-verification-fee', authenticate, authorize(['admin']), async (req, res) => {
  try {
    const fee = await getSellerVerificationFee();
    res.json({ fee });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.put('/admin/seller-verification-fee', authenticate, authorize(['admin']), [
  body('amount').isFloat({ min: 0 }).withMessage('Amount must be a positive number')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const fee = await setSellerVerificationFee(req.body.amount);
    res.json({ message: 'Seller verification fee updated', fee });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.put('/admin/sellers/:id/verified-badge', authenticate, authorize(['admin']), [
  body('action').isIn(['verify', 'reject', 'clear']).withMessage('Invalid action')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (user.role !== 'seller') return res.status(400).json({ message: 'Target user is not a seller' });

    const action = req.body.action;
    const waiveFee = Boolean(req.body.waiveFee);
    const note = String(req.body.note || '').trim();

    if (action === 'verify') {
      // Document review first: the seller application must be approved.
      // Waiving the fee bypasses the payment check only, never this.
      if (user.sellerApplication?.status !== 'approved') {
        return res.status(400).json({
          message: 'Seller documents must be approved first. Approve the seller application before granting the verified badge.'
        });
      }
      // A submitted verification claim must exist (badgeStatus 'pending'
      // from POST /seller/verification/request, or a previous 'paid'
      // claim) — unless the admin explicitly waives the fee.
      const claimBadgeStatus = user.sellerVerification?.badgeStatus || 'unverified';
      const claimPaymentStatus = user.sellerVerification?.paymentStatus || 'unpaid';
      if (!waiveFee && claimBadgeStatus !== 'pending' && claimPaymentStatus !== 'paid') {
        return res.status(400).json({
          message: 'No pending verification request for this seller. Ask the seller to submit a verification request first, or pass waiveFee=true.'
        });
      }
      const requiredFee = Number(user.sellerVerification?.subscriptionFeeAmount || 0);
      const paidAmount = Number(user.sellerVerification?.tipPaidAmount || 0);
      const hasPaidEnough = paidAmount >= requiredFee;
      // Manual check: only a submitted payment claim ('pending-review', or
      // 'waived' for a zero fee) can be approved as paid. 'unpaid' means no
      // verification request was ever submitted for this seller.
      const paymentStatus = user.sellerVerification?.paymentStatus || 'unpaid';
      if (!waiveFee && requiredFee > 0 && paymentStatus !== 'pending-review' && paymentStatus !== 'paid') {
        return res.status(400).json({
          message: 'No pending payment claim to verify for this seller. Ask the seller to submit a verification request first.'
        });
      }

      if (!waiveFee && !hasPaidEnough) {
        return res.status(400).json({
          message: `Seller has not paid required subscription fee (required ৳${requiredFee.toFixed(2)}). Use waiveFee=true to bypass.`
        });
      }

      user.isSellerVerifiedBadge = true;
      user.sellerVerification.badgeStatus = 'verified';
      user.sellerVerification.paymentStatus = waiveFee ? 'waived' : (requiredFee === 0 ? 'waived' : 'paid');
      user.sellerVerification.verifiedAt = new Date();
      user.sellerVerification.rejectedAt = null;
      user.sellerVerification.reviewedBy = req.user._id;
      user.sellerVerification.note = note;
    } else if (action === 'reject') {
      user.isSellerVerifiedBadge = false;
      user.sellerVerification.badgeStatus = 'rejected';
      // The payment claim was not accepted: it is not paid.
      if (user.sellerVerification.paymentStatus === 'pending-review') {
        user.sellerVerification.paymentStatus = 'unpaid';
      }
      user.sellerVerification.rejectedAt = new Date();
      user.sellerVerification.verifiedAt = null;
      user.sellerVerification.reviewedBy = req.user._id;
      user.sellerVerification.note = note;
    } else {
      user.isSellerVerifiedBadge = false;
      user.sellerVerification.badgeStatus = 'unverified';
      user.sellerVerification.paymentStatus = 'unpaid';
      user.sellerVerification.requestedAt = null;
      user.sellerVerification.verifiedAt = null;
      user.sellerVerification.rejectedAt = null;
      user.sellerVerification.reviewedBy = req.user._id;
      user.sellerVerification.note = note;
    }

    await user.save();

    res.json({
      message: 'Seller verified badge status updated',
      user: {
        id: user._id,
        isSellerVerifiedBadge: Boolean(user.isSellerVerifiedBadge),
        sellerVerification: user.sellerVerification
      }
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Authenticated wishlist
router.get('/wishlist', authenticate, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).populate({
      path: 'wishlist',
      match: { isApproved: true, isActive: true }
    });
    res.json(user?.wishlist || []);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/wishlist/:productId', authenticate, async (req, res) => {
  try {
    const product = await Product.findById(req.params.productId);
    if (!product || !product.isApproved || !product.isActive) {
      return res.status(404).json({ message: 'Product not found' });
    }

    const user = await User.findById(req.user._id);
    const exists = user.wishlist.some((id) => id.toString() === req.params.productId);
    if (!exists) user.wishlist.push(product._id);
    await user.save();

    const populated = await User.findById(req.user._id).populate({
      path: 'wishlist',
      match: { isApproved: true, isActive: true }
    });

    res.json({ message: 'Added to wishlist', wishlist: populated?.wishlist || [] });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.delete('/wishlist/:productId', authenticate, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    user.wishlist = user.wishlist.filter((id) => id.toString() !== req.params.productId);
    await user.save();

    const populated = await User.findById(req.user._id).populate({
      path: 'wishlist',
      match: { isApproved: true, isActive: true }
    });

    res.json({ message: 'Removed from wishlist', wishlist: populated?.wishlist || [] });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Update name / phone (authenticated)
router.put('/profile', authenticate, async (req, res) => {
  try {
    const { name, phone } = req.body;
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (name) user.name = String(name).trim();
    if (phone !== undefined) user.phone = String(phone).trim();
    await user.save();
    res.json({ message: 'Profile updated', user: { id: user._id, name: user.name, phone: user.phone, email: user.email, role: user.role } });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Change password (authenticated, requires current password)
router.put('/change-password', authenticate, [
  body('currentPassword').notEmpty().withMessage('Current password is required'),
  body('newPassword').isLength({ min: 6 }).withMessage('New password must be at least 6 characters')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ message: errors.array()[0].msg });

  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const match = await bcrypt.compare(req.body.currentPassword, user.password);
    if (!match) return res.status(400).json({ message: 'Current password is incorrect' });

    user.password = await bcrypt.hash(req.body.newPassword, 10);
    // Invalidate all other sessions: bump tokenVersion and stamp the change.
    user.passwordChangedAt = new Date();
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    res.json({ message: 'Password changed successfully' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Public seller list for the sitemap (no auth required).
// Returns ONLY approved sellers, and only the fields a sitemap needs
// (_id + updatedAt). No names, emails, phones or documents - the public
// /seller/:id profile is the place for storefront details. The old
// sitemap fetched this path and always got 404, so seller storefronts
// were never in any sitemap.
router.get('/sellers/public', async (req, res) => {
  try {
    const sellers = await User.find({
      role: 'seller',
      'sellerApplication.status': 'approved',
    })
      .select('_id updatedAt')
      .sort({ updatedAt: -1 })
      .limit(5000)
      .lean();
    res.json(sellers.map((s) => ({ _id: s._id, updatedAt: s.updatedAt })));
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Public seller profile (no auth required)
router.get('/seller/:id', async (req, res) => {
  try {
    const seller = await User.findById(req.params.id).select('name isSellerVerifiedBadge createdAt role sellerApplication.storeName sellerApplication.photoUrl');
    if (!seller || seller.role !== 'seller') return res.status(404).json({ message: 'Seller not found' });
    res.json({
      _id: seller._id,
      name: seller.name,
      storeName: seller.sellerApplication?.storeName || seller.name,
      photoUrl: seller.sellerApplication?.photoUrl,
      isSellerVerifiedBadge: Boolean(seller.isSellerVerifiedBadge),
      createdAt: seller.createdAt
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
