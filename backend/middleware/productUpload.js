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

// ── Strict file filter: images for photos, MP4 only for video ─────────────────
// Both the MIME type AND the file extension must be allowlisted. Anything else
// (HTML/JS/SVG/executables, other video or image formats) is rejected so an
// upload can never become a stored-XSS payload served from /uploads.
// NOTE: magic-byte verification is not done here — no helper for it exists in
// the codebase and multer's fileFilter runs before any file bytes are available.
const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const ALLOWED_IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const ALLOWED_VIDEO_MIMES = ['video/mp4'];
const ALLOWED_VIDEO_EXTS = ['.mp4'];

const productFileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (file.fieldname === 'video') {
    if (ALLOWED_VIDEO_MIMES.includes(file.mimetype) && ALLOWED_VIDEO_EXTS.includes(ext)) {
      return cb(null, true);
    }
  } else if (file.fieldname === 'photos') {
    if (ALLOWED_IMAGE_MIMES.includes(file.mimetype) && ALLOWED_IMAGE_EXTS.includes(ext)) {
      return cb(null, true);
    }
  }
  cb(new Error(`Invalid file type for ${file.fieldname}: only JPG, PNG or WebP images and MP4 video are allowed`));
};

// ── Multer: memory storage when using Cloudinary, disk otherwise ──────────────
let upload;

if (IS_CLOUD) {
  // Store files in memory — we upload to Cloudinary manually afterwards
  upload = multer({
    storage: multer.memoryStorage(),
    fileFilter: productFileFilter,
    limits: { fileSize: 10 * 1024 * 1024, files: 4 }
  });
} else {
  const uploadRoot = path.join(__dirname, '..', 'uploads', 'products');
  fs.mkdirSync(uploadRoot, { recursive: true });

  upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, uploadRoot),
      filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        cb(null, `${file.fieldname}-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
      }
    }),
    fileFilter: productFileFilter,
    limits: { fileSize: 10 * 1024 * 1024, files: 4 }
  });
}

const uploadProductMedia = upload.fields([
  { name: 'photos', maxCount: 3 },
  { name: 'video', maxCount: 1 }
]);

// ── Helper: upload a single buffer to Cloudinary ──────────────────────────────
function uploadBufferToCloudinary(buffer, options = {}) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: 'openbazar/products', ...options },
      (error, result) => {
        if (error) reject(error);
        else resolve(result.secure_url);
      }
    );
    stream.end(buffer);
  });
}

// ── Upload all in-memory files to Cloudinary (call after multer middleware) ───
async function processUploads(req) {
  if (!IS_CLOUD) return; // disk storage: files already have a path

  const photoFiles = req.files?.photos || [];
  const videoFile = (req.files?.video || [])[0];

  // Upload photos
  if (photoFiles.length) {
    const urls = await Promise.all(
      photoFiles.map((f) => uploadBufferToCloudinary(f.buffer, { resource_type: 'image' }))
    );
    // Replace in-memory files with Cloudinary URLs stored in file.path
    urls.forEach((url, i) => { photoFiles[i].path = url; });
  }

  // Upload video
  if (videoFile) {
    const url = await uploadBufferToCloudinary(videoFile.buffer, {
      resource_type: 'video',
      folder: 'openbazar/products/videos'
    });
    videoFile.path = url;
  }
}

module.exports = { uploadProductMedia, processUploads, cloudinary };
