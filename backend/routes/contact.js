// Public contact form: POST /api/contact
//
// Validated (name, valid email, message required, with length caps) and
// rate-limited. Sends via the existing Resend helper (utils/emailSender.js).
// Fails closed: if RESEND_API_KEY is missing, or no recipient is configured,
// or the send itself fails, the caller gets 503 — never a fake success.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const { sendEmail } = require('../utils/emailSender');

const router = express.Router();

// 5 messages per 15 minutes per IP — enough for a real person retrying a
// failed submit, tight enough to stop form spam.
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ message: 'Too many messages. Please try again later.' });
  }
});

// Escape user input before it goes into the HTML email body.
const escapeHtml = (value) => String(value || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

router.post('/', contactLimiter, [
  body('name').trim().notEmpty().withMessage('Name is required')
    .isLength({ max: 100 }).withMessage('Name must be at most 100 characters'),
  body('email').trim().isEmail().withMessage('A valid email is required')
    .isLength({ max: 254 }).withMessage('Email must be at most 254 characters'),
  body('subject').optional().trim()
    .isLength({ max: 200 }).withMessage('Subject must be at most 200 characters'),
  body('message').trim().notEmpty().withMessage('Message is required')
    .isLength({ max: 5000 }).withMessage('Message must be at most 5000 characters')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  // Fail closed when email delivery is not configured: do not pretend the
  // message was sent. sendEmail also returns false (not an exception) when
  // RESEND_API_KEY is missing, so check up front for a clear message.
  if (!process.env.RESEND_API_KEY) {
    return res.status(503).json({ message: 'Contact form is unavailable right now. Please email us directly.' });
  }

  const recipient = process.env.CONTACT_EMAIL || process.env.ADMIN_EMAIL;
  if (!recipient) {
    return res.status(503).json({ message: 'Contact form is unavailable right now. Please email us directly.' });
  }

  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const subject = String(req.body.subject || 'New contact message').trim();
  const message = String(req.body.message || '').trim();

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px;">
      <h2 style="color: #14532D;">New contact message — OpenBazar</h2>
      <p><strong>From:</strong> ${escapeHtml(name)} &lt;${escapeHtml(email)}&gt;</p>
      <p><strong>Subject:</strong> ${escapeHtml(subject)}</p>
      <hr />
      <p style="white-space: pre-wrap;">${escapeHtml(message)}</p>
    </div>
  `;

  try {
    const sent = await sendEmail(recipient, `[OpenBazar Contact] ${subject}`, html);
    if (!sent) {
      return res.status(503).json({ message: 'Could not send your message. Please try again later.' });
    }
    res.json({ message: 'Message sent. We will get back to you soon.' });
  } catch (err) {
    console.error('[Contact] Failed to send contact email:', err);
    res.status(503).json({ message: 'Could not send your message. Please try again later.' });
  }
});

module.exports = router;
