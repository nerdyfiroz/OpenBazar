// JWT Auth Middleware & Role Protection
// Upgrade: Add refresh tokens, 2FA, OAuth, etc.
const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Fields that must NEVER leave the server on a user object: credentials,
// live OTPs / OTP hashes, and email-verification token hashes. Every user
// load in this file excludes all of them; routes must additionally return
// explicit DTOs, never the raw Mongoose document (see routes/auth.js).
const SENSITIVE_USER_FIELDS =
  '-password -otp -otpHash -otpExpiry -otpAttempts ' +
  '-emailVerificationTokenHash -emailVerificationTokenExpiry ' +
  '-phoneOtpHash -phoneOtpExpiresAt -phoneOtpAttempts';

// A JWT is valid only if it was issued after the user's last password change
// and carries the user's current tokenVersion. Tokens issued before this
// scheme existed carry no tokenVersion claim and are treated as version 0,
// so they keep working until the next password reset/change bumps the
// version (at which point they are rejected). JWT expiry stays 7d only
// because this check is in place.
const isTokenCurrent = (decoded, user) => {
  if (!decoded || !user) return false;
  const tokenVersion = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 0;
  if (tokenVersion !== (user.tokenVersion || 0)) return false;
  if (user.passwordChangedAt && decoded.iat) {
    if (decoded.iat * 1000 < new Date(user.passwordChangedAt).getTime()) return false;
  }
  return true;
};

module.exports = {
  authenticate: async (req, res, next) => {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    if (!token) return res.status(401).json({ message: 'No token, auth denied' });
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      req.user = await User.findById(decoded.id).select(SENSITIVE_USER_FIELDS);
      if (!req.user) return res.status(401).json({ message: 'User not found' });
      if (req.user.isBlocked) return res.status(403).json({ message: 'User blocked' });
      if (!isTokenCurrent(decoded, req.user)) {
        return res.status(401).json({ message: 'Session expired. Please log in again.' });
      }
      next();
    } catch (err) {
      res.status(401).json({ message: 'Token invalid' });
    }
  },
  authorize: (roles = []) => (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'No token, auth denied' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Forbidden: Insufficient role' });
    }
    next();
  },
  optionalAuthenticate: async (req, res, next) => {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    if (!token) {
      req.user = null;
      return next();
    }

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      req.user = await User.findById(decoded.id).select(SENSITIVE_USER_FIELDS);
      if (!req.user) {
        req.user = null;
      } else if (req.user.isBlocked) {
        return res.status(403).json({ message: 'User blocked' });
      } else if (!isTokenCurrent(decoded, req.user)) {
        // Revoked/expired session: treat exactly like an anonymous guest,
        // matching this middleware's design (invalid tokens => guest).
        req.user = null;
      }
      next();
    } catch (err) {
      req.user = null;
      next();
    }
  }
};
