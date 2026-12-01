const multer = require('multer');
const path = require('path');
const fs = require('fs');

// ── Cloudinary (optional — falls back to disk if env vars are missing) ────────
const IS_CLOUD =
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET;

let cloudinary = null;
if (IS_CLOUD) {
  cloudinary = require('cloudinary').v2;
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
}

// Strict allowlist: JPEG/PNG/WebP images only, for every field. Both the MIME
// type AND the file extension must match; everything else (including PDFs,
// which the old filter allowed for idDocument) is rejected.
const ALLOWED_VERIFICATION_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const ALLOWED_VERIFICATION_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const VERIFICATION_FIELDS = ['idDocument', 'photo', 'faceVerification'];

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (
    VERIFICATION_FIELDS.includes(file.fieldname)
    && ALLOWED_VERIFICATION_MIMES.includes(file.mimetype)
    && ALLOWED_VERIFICATION_EXTS.includes(ext)
  ) return cb(null, true);

  cb(new Error('Invalid file type for seller verification documents: only JPG, PNG or WebP images are allowed'));
};

let upload;

if (IS_CLOUD) {
  upload = multer({
    storage: multer.memoryStorage(),
    fileFilter,
    limits: { fileSize: 10 * 1024 * 1024, files: 3 }
  });
} else {
  // ID documents live OUTSIDE the public static root (see server.js /uploads).
  // They are served only via GET /api/verification-files (admin / owning seller).
  const uploadRoot = path.join(__dirname, '..', 'uploads-private', 'seller-verification');
  fs.mkdirSync(uploadRoot, { recursive: true });

  upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, uploadRoot),
      filename: (req, file, cb) => {
        const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
        const ext = path.extname(file.originalname);
        cb(null, `${file.fieldname}-${uniqueSuffix}${ext}`);
      }
    }),
    fileFilter,
    limits: { fileSize: 10 * 1024 * 1024, files: 3 }
  });
}

const uploadSellerVerification = upload.fields([
  { name: 'idDocument', maxCount: 1 },
  { name: 'photo', maxCount: 1 },
  { name: 'faceVerification', maxCount: 1 }
]);

// ── Helper: upload a single buffer to Cloudinary ──────────────────────────────
function uploadBufferToCloudinary(buffer, options = {}) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: 'openbazar/seller-verification', ...options },
      (error, result) => {
        if (error) reject(error);
        else resolve(result.secure_url);
      }
    );
    stream.end(buffer);
  });
}

// ── Upload all in-memory files to Cloudinary (call after multer middleware) ───
async function processVerificationUploads(req) {
  if (!IS_CLOUD) return;

  const fields = ['idDocument', 'photo', 'faceVerification'];
  
  for (const field of fields) {
    const file = req.files?.[field]?.[0];
    if (file && file.buffer) {
      const url = await uploadBufferToCloudinary(file.buffer, {
        resource_type: file.mimetype === 'application/pdf' ? 'raw' : 'image'
      });
      file.path = url;
    }
  }
}

module.exports = { uploadSellerVerification, processVerificationUploads, cloudinary };
