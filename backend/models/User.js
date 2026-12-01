// User Schema: Buyer, Seller, Admin roles
// Upgrade: Add address, profile, KYC, social login, etc. for future scaling
const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  phone: { type: String, default: '' },
  password: { type: String, default: '' },
  googleId: { type: String, default: '' },
  role: { type: String, enum: ['user', 'seller', 'admin'], default: 'user' },
  isBlocked: { type: Boolean, default: false },
  isSellerVerifiedBadge: { type: Boolean, default: false },
  sellerApplication: {
    status: { type: String, enum: ['none', 'pending', 'approved', 'rejected'], default: 'none' },
    storeName: { type: String, default: '' },
    realName: { type: String, default: '' },
    idType: { type: String, enum: ['', 'national-id', 'driving-license', 'passport'], default: '' },
    idNumber: { type: String, default: '' },
    bankDetails: { type: String, default: '' },
    phoneNumber: { type: String, default: '' },
    photoUrl: { type: String, default: '' },
    faceVerificationUrl: { type: String, default: '' },
    idDocumentUrl: { type: String, default: '' },
    submittedAt: { type: Date, default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: '' }
  },
  sellerVerification: {
    badgeStatus: { type: String, enum: ['unverified', 'pending', 'verified', 'rejected'], default: 'unverified' },
    subscriptionFeeAmount: { type: Number, default: 0 },
    tipPaidAmount: { type: Number, default: 0 },
    paymentStatus: { type: String, enum: ['unpaid', 'pending-review', 'paid', 'waived'], default: 'unpaid' },
    transactionRef: { type: String, default: '' },
    requestedAt: { type: Date, default: null },
    verifiedAt: { type: Date, default: null },
    rejectedAt: { type: Date, default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    note: { type: String, default: '' }
  },
  wishlist: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
  // Phase 4 — OpenBazar Coins balance (cached; the PointLedger is the
  // source of truth). 1 point earned per ৳1 spent on delivered+paid
  // orders; 100 points redeem for ৳1. Points expire after 12 months,
  // are never cash and never transferable.
  pointsBalance: { type: Number, default: 0, min: 0 },
  // Email OTP: only a SHA-256 hash is ever stored (never the plaintext code).
  // Same pattern as the phone OTP below. Plaintext `otp` field removed.
  otpHash: { type: String, default: '' },
  otpExpiry: { type: Date, default: null },
  otpAttempts: { type: Number, default: 0 },
  emailVerificationTokenHash: { type: String },
  emailVerificationTokenExpiry: { type: Date },
  isVerified: { type: Boolean, default: false },
  // ── Phone OTP verification (Google sign-up flow) ──────────────────────────
  phoneVerified:      { type: Boolean, default: false },
  phoneOtpHash:       { type: String,  default: '' },
  phoneOtpExpiresAt:  { type: Date,    default: null },
  phoneOtpAttempts:   { type: Number,  default: 0 },
  // ── Session invalidation ──────────────────────────────────────────────────
  // passwordChangedAt: JWTs issued (iat) before this timestamp are rejected.
  // tokenVersion: incremented on password reset / change; the JWT must carry
  // the matching version or it is rejected. Together these invalidate old
  // tokens without a server-side blacklist. JWT expiry stays 7d only because
  // this check is in place (see middleware/auth.js).
  passwordChangedAt: { type: Date, default: null },
  tokenVersion: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  // Upgrade: Add address, profile, etc.
});

module.exports = mongoose.model('User', UserSchema);
