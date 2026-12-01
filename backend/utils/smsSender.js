/**
 * smsSender.js
 *
 * SMS utility for OpenBazar Mobile Verification.
 * Supported real gateways only:
 *   1. Greenweb BD Gateway (GREENWEB_API_TOKEN)
 *   2. BulkSMSBD (BULKSMSBD_API_KEY)
 *   3. Twilio SMS (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN)
 *
 * There is intentionally NO console-log / "free" provider: logging an OTP
 * to the server console leaks live verification codes to anyone who can
 * read the logs, and reporting success without delivery is dishonest.
 * If no gateway is configured, sending fails closed and the caller must
 * surface the failure to the client instead of reporting success.
 *
 * Env vars:
 *   SMS_PROVIDER — 'greenweb' | 'bulksmsbd' | 'twilio' (unset = not configured)
 *   SMS_FROM     — Sender number / alphanumeric ID (Twilio)
 */

const SMS_PROVIDER = (process.env.SMS_PROVIDER || '').toLowerCase();

/**
 * Normalise a Bangladesh mobile number to E.164 format.
 * "01712345678" → "+8801712345678"
 */
function normalizeBdPhone(phone) {
  const clean = String(phone).replace(/\s+/g, '').trim();
  if (clean.startsWith('+88')) return clean;
  if (clean.startsWith('88')) return `+${clean}`;
  if (clean.startsWith('0')) return `+88${clean}`;
  return `+88${clean}`;
}

/**
 * Validate Bangladeshi mobile number (raw, before normalisation).
 * Accepts: 01[3-9]XXXXXXXX (11 digits)
 */
function isValidBdPhone(phone) {
  const clean = String(phone).replace(/\s+/g, '').trim();
  return /^01[3-9]\d{8}$/.test(clean);
}

/**
 * Send an SMS via the configured provider.
 * Returns { success: true } on delivery, or
 * { success: false, error } when no gateway is configured or delivery fails.
 * Never logs the message body (it contains the OTP).
 * @param {string} to        – normalised E.164 phone number
 * @param {string} message   – SMS body text
 */
async function sendSmsViaProvider(to, message, rawPhone) {
  const provider = (process.env.SMS_PROVIDER || '').toLowerCase();

  // 1. Greenweb BD Gateway (Very cheap BD SMS Gateway)
  if (provider === 'greenweb' || process.env.GREENWEB_API_TOKEN) {
    const token = process.env.GREENWEB_API_TOKEN;
    if (!token) return { success: false, error: 'SMS provider not configured' };
    try {
      const url = `https://api.greenweb.com.bd/api.php?token=${encodeURIComponent(token)}&to=${encodeURIComponent(rawPhone)}&message=${encodeURIComponent(message)}`;
      const res = await fetch(url);
      if (!res.ok) return { success: false, error: 'SMS delivery failed' };
      return { success: true };
    } catch (err) {
      return { success: false, error: 'SMS delivery failed' };
    }
  }

  // 2. BulkSMS BD Gateway (bd.bulksms.com / bulksmsbd.net)
  if (provider === 'bulksmsbd' || process.env.BULKSMSBD_API_KEY) {
    const apiKey = process.env.BULKSMSBD_API_KEY;
    const senderId = process.env.BULKSMSBD_SENDER_ID || '8809612737373';
    if (!apiKey) return { success: false, error: 'SMS provider not configured' };
    try {
      const url = `http://bulksmsbd.net/api/smsapi?api_key=${encodeURIComponent(apiKey)}&type=text&number=${encodeURIComponent(rawPhone)}&senderid=${encodeURIComponent(senderId)}&message=${encodeURIComponent(message)}`;
      const res = await fetch(url);
      if (!res.ok) return { success: false, error: 'SMS delivery failed' };
      return { success: true };
    } catch (err) {
      return { success: false, error: 'SMS delivery failed' };
    }
  }

  // 3. Twilio Gateway
  if (provider === 'twilio' || (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN)) {
    if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN || !process.env.SMS_FROM) {
      return { success: false, error: 'SMS provider not configured' };
    }
    let twilio;
    try {
      twilio = require('twilio');
    } catch (err) {
      // `twilio` is not a declared dependency; fail closed instead of crashing.
      return { success: false, error: 'SMS provider not configured' };
    }
    try {
      const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
      await client.messages.create({ body: message, from: process.env.SMS_FROM, to });
      return { success: true };
    } catch (err) {
      return { success: false, error: 'SMS delivery failed' };
    }
  }

  // No gateway configured (or unknown SMS_PROVIDER): fail closed.
  // Do NOT log the OTP and do NOT pretend the SMS was sent.
  return { success: false, error: 'SMS provider not configured' };
}

/**
 * Send a phone OTP via a real SMS gateway.
 * Returns { success: true, normalized, maskedPhone } on delivery, or
 * { success: false, error } when delivery did not happen. Throws only on
 * an invalid phone number. Never logs the OTP.
 * @param {string} phone  – raw Bangladesh phone (01XXXXXXXXX)
 * @param {string} otp    – 6-digit OTP string
 */
async function sendPhoneOtp(phone, otp) {
  if (!isValidBdPhone(phone)) {
    throw new Error('Invalid Bangladesh phone number format. Use 11-digit mobile number starting with 01.');
  }
  const normalized = normalizeBdPhone(phone);
  const maskedPhone = `+880••••••${phone.slice(-2)}`;
  const message = `Your OpenBazar verification code is: ${otp}. Valid for 10 minutes. Do not share it.`;

  const result = await sendSmsViaProvider(normalized, message, phone);
  if (!result.success) {
    return { success: false, error: result.error || 'SMS delivery failed', normalized, maskedPhone };
  }

  return {
    success: true,
    normalized,
    maskedPhone
  };
}

module.exports = { sendPhoneOtp, normalizeBdPhone, isValidBdPhone, SMS_PROVIDER };
