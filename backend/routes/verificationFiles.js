// Authenticated serving of seller-verification files.
//
// Contract with the uploads move (Worker C): seller-verification files live
// ONLY under backend/uploads-private/seller-verification/ — outside the
// public express.static root for backend/uploads/ (product images). This
// router is mounted at /api/verification-files in server.js.
//
// Access: an admin may fetch any file; a seller may fetch only their own
// verification files (matched against the document URLs stored on their
// sellerApplication). Everyone else gets 403. Path traversal is rejected
// outright and the resolved path is verified to stay inside the private dir.
const express = require('express');
const path = require('path');
const fs = require('fs');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

const VERIFICATION_DIR = path.resolve(__dirname, '..', 'uploads-private', 'seller-verification');

const ownsVerificationFile = (user, filename) => {
  if (!user || !user.sellerApplication) return false;
  const urls = [
    user.sellerApplication.photoUrl,
    user.sellerApplication.faceVerificationUrl,
    user.sellerApplication.idDocumentUrl
  ];
  return urls.some((url) => typeof url === 'string' && url && url.split('/').pop() === filename);
};

router.get('/:filename', authenticate, async (req, res) => {
  const { filename } = req.params;

  // Reject path traversal outright: no separators, no parent refs, no
  // absolute paths, no empty names. Only a bare filename is ever served.
  if (
    !filename ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('..') ||
    path.basename(filename) !== filename
  ) {
    return res.status(400).json({ message: 'Invalid filename' });
  }

  const resolved = path.resolve(VERIFICATION_DIR, filename);
  if (resolved !== VERIFICATION_DIR && !resolved.startsWith(VERIFICATION_DIR + path.sep)) {
    return res.status(400).json({ message: 'Invalid filename' });
  }

  // Admin: any file. Seller: only their own verification documents.
  // (Admin check uses the role re-read from the DB by `authenticate`.)
  const isAdmin = req.user?.role === 'admin';
  if (!isAdmin && !ownsVerificationFile(req.user, filename)) {
    return res.status(403).json({ message: 'Forbidden: not your verification file' });
  }

  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return res.status(404).json({ message: 'File not found' });
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', 'inline');
  return res.sendFile(resolved);
});

module.exports = router;
