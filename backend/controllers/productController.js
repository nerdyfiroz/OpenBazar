// Product Controller: CRUD, approval, seller-only management
// Upgrade: Add image upload, product reviews, search/filter, etc.
const Product = require('../models/Product');
const { processUploads } = require('../middleware/productUpload');
const { isSaleActive, effectivePrice, saleWindowFilter } = require('../utils/effectivePrice');

const SELLER_ALLOWED_CATEGORIES = ['Electronics', 'Fashion', 'Beauty', 'Home & Living', 'Sports', 'Toys', 'Grocery', 'Food'];

const normalizeSellerCategory = (rawCategory) => {
  const normalized = String(rawCategory || '').trim().toLowerCase();
  if (!normalized) return '';

  return SELLER_ALLOWED_CATEGORIES.find((category) => category.toLowerCase() === normalized) || '';
};

const normalizeList = (value) => {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === 'string') return value.split(',').map((item) => String(item).trim()).filter(Boolean);
  return [];
};

const tryParseJson = (value) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  const looksLikeJson =
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}'));
  if (!looksLikeJson) return value;
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
};

const normalizeWeightPrices = (value) => {
  const parsed = tryParseJson(value);

  // Accept either an array of {weight, price} or an object map { '5kg': 500, ... }
  let arr = parsed;
  if (arr && typeof arr === 'object' && !Array.isArray(arr)) {
    arr = Object.entries(arr).map(([weight, price]) => ({ weight, price }));
  }

  if (!Array.isArray(arr)) return [];

  return arr
    .map((wp) => ({
      weight: typeof wp?.weight === 'string' ? wp.weight.trim() : '',
      price: wp?.price === '' || wp?.price === null || wp?.price === undefined ? NaN : Number(wp.price)
    }))
    .filter((wp) => Boolean(wp.weight) && Number.isFinite(wp.price) && wp.price >= 0);
};

const getUploadedMedia = (req) => {
  const uploadedPhotos = (req.files?.photos || []).slice(0, 3);
  const uploadedVideo = (req.files?.video || [])[0] || null;

  // Cloudinary storage: file.path = secure_url, file.filename = public_id
  // Disk storage: file.path = absolute disk path → convert to relative URL
  const toUrl = (file) => {
    if (!file) return null;
    // Cloudinary files have a secure_url-like path (starts with https://)
    if (file.path && (file.path.startsWith('http://') || file.path.startsWith('https://'))) {
      return file.path;
    }
    // Disk storage — serve via /uploads/...
    return `/uploads/products/${file.filename}`;
  };

  const photoUrls = uploadedPhotos.map(toUrl).filter(Boolean);
  const videoData = uploadedVideo
    ? {
        url: toUrl(uploadedVideo),
        originalName: uploadedVideo.originalname,
        mimeType: uploadedVideo.mimetype,
        size: uploadedVideo.size
      }
    : null;

  return { photoUrls, videoData };
};

const PAID_STATUSES = ['paid', 'confirmed', 'processing', 'shipped', 'delivered'];

// Public shape for a review: never expose the reviewer's email or phone.
// `verified` is the STORED flag on the review — true only when the review
// was written after addOrUpdateReview confirmed a delivered order for
// this product (logged-in user, or guest matching BOTH email and phone).
// It is deliberately NOT inferred from rev.user / rev.orderId: a review
// with a user or orderId but no delivered-order check must never read as
// verified (e.g. reviews written before the check was tightened).
const publicReview = (rev) => ({
  name: rev.name,
  rating: rev.rating,
  comment: rev.comment,
  createdAt: rev.createdAt,
  verified: rev.verified === true
});

exports.createProduct = async (req, res) => {
  try {
    const {
      name,
      description,
      price,
      discountPrice,
      saleType,
      salePercent,
      category,
      brand,
      specifications,
      images,
      colors,
      sizes,
      accessories,
      preorderStartAt,
      preorderEndAt,
      saleStartAt,
      saleEndAt,
      weightPrices
    } = req.body;

    const normalizedSalePercent = salePercent !== undefined && salePercent !== null && salePercent !== ''
      ? Number(salePercent)
      : 0;
    const normalizedCategory = normalizeSellerCategory(category);

    if (!normalizedCategory) {
      return res.status(400).json({
        message: `Category must be one of: ${SELLER_ALLOWED_CATEGORIES.join(', ')}`
      });
    }

    const basePrice = Number(price);
    const computedDiscountPrice = normalizedSalePercent > 0
      ? Math.max(0, Number((basePrice * (1 - normalizedSalePercent / 100)).toFixed(2)))
      : (discountPrice ?? null);

    if (computedDiscountPrice !== undefined && computedDiscountPrice !== null && Number(computedDiscountPrice) > basePrice) {
      return res.status(400).json({ message: 'Discount price cannot be greater than base price' });
    }

    await processUploads(req);
    const { photoUrls, videoData } = getUploadedMedia(req);
    const bodyPhotos = normalizeList(req.body.photos || images);
    const finalPhotos = [...photoUrls, ...bodyPhotos];

    if (finalPhotos.length > 3) {
      return res.status(400).json({ message: 'You can upload up to 3 photos only' });
    }

    if (videoData && videoData.size > 10 * 1024 * 1024) {
      return res.status(400).json({ message: 'Video must be 10 MB or smaller' });
    }

    const bodyVideoUrl = typeof req.body.videoUrl === 'string' ? req.body.videoUrl.trim() : '';
    if (videoData && bodyVideoUrl) {
      return res.status(400).json({ message: 'Please provide only one video for the product' });
    }
    const finalVideo = videoData || (bodyVideoUrl ? { url: bodyVideoUrl, originalName: '', mimeType: '', size: 0 } : undefined);

    const productPayload = {
      name,
      description,
      saleType: ['sale', 'preorder'].includes(saleType) ? saleType : 'regular',
      price: basePrice,
      salePercent: normalizedSalePercent,
      discountPrice: computedDiscountPrice,
      category: normalizedCategory,
      brand,
      specifications,
      colors: normalizeList(colors),
      sizes: normalizeList(sizes),
      accessories: normalizeList(accessories),
      preorderStartAt: preorderStartAt || null,
      preorderEndAt: preorderEndAt || null,
      saleStartAt: saleStartAt || null,
      saleEndAt: saleEndAt || null,
      weightPrices: normalizeWeightPrices(weightPrices),
      photos: finalPhotos,
      images: finalPhotos,
      seller: req.user._id,
      stock: req.body.stock !== undefined && req.body.stock !== '' ? Number(req.body.stock) : 9999,
      isApproved: false // Admin approval required
    };

    if (finalVideo) {
      productPayload.video = finalVideo;
    }

    const product = new Product(productPayload);
    await product.save();
    res.json({ message: 'Product submitted for approval', product });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getSellerProducts = async (req, res) => {
  try {
    const products = await Product.find({ seller: req.user._id });
    res.json(products);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getAllProducts = async (req, res) => {
  try {
    const User = require('../models/User'); // Need User for trusted seller filter
    const {
      q,
      category,
      brand,
      minPrice,
      maxPrice,
      rating,
      seller,
      saleType,
      trustedSeller,
      sort = 'newest',
      page = 1,
      limit = 20
    } = req.query;

    const filter = { isApproved: true, isActive: true };
    if (seller) filter.seller = seller; // Public seller profile filter

    // Phase 4 — OpenBazar Choice collection (?choice=true).
    if (req.query.choice === 'true') filter.isChoice = true;

    if (trustedSeller === 'true') {
      const verifiedSellers = await User.find({ isSellerVerifiedBadge: true }).select('_id');
      filter.seller = { $in: verifiedSellers.map(u => u._id) };
    }

    if (saleType) {
      const types = String(saleType).split(',').map(s => s.trim());
      const saleTypeConditions = [];

      // If 'sale' is requested, also include regular products that have an active discount
      if (types.includes('sale')) {
        saleTypeConditions.push({ saleType: 'sale' });
        saleTypeConditions.push({ salePercent: { $gt: 0 } });
        saleTypeConditions.push({ discountPrice: { $gt: 0 } });
      }

      // Remove 'sale' from basic exact matches if we handled it above, but we can just use $or
      const exactTypes = types.filter(t => t !== 'sale');
      if (exactTypes.length > 0) {
        saleTypeConditions.push({ saleType: { $in: exactTypes } });
      }

      if (saleTypeConditions.length > 0) {
        // Phase 4 — a sale listing only shows products whose sale window
        // is actually open right now. Expired sales revert to base price
        // and must not appear as deals (see utils/effectivePrice).
        filter.$and = filter.$and || [];
        filter.$and.push({ $and: [{ $or: saleTypeConditions }, saleWindowFilter(new Date())] });
      }
    }

    if (q) {
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { name: { $regex: q, $options: 'i' } },
          { category: { $regex: q, $options: 'i' } },
          { brand: { $regex: q, $options: 'i' } }
        ]
      });
    }

    if (category) filter.category = { $regex: category, $options: 'i' };
    if (brand) filter.brand = { $regex: brand, $options: 'i' };
    if (rating) filter.rating = { $gte: Number(rating) };
    if (minPrice || maxPrice) {
      filter.price = {};
      if (minPrice !== undefined) filter.price.$gte = Number(minPrice);
      if (maxPrice !== undefined) filter.price.$lte = Number(maxPrice);
    }

    let sortOption = { createdAt: -1 };
    if (sort === 'price_asc') sortOption = { price: 1 };
    if (sort === 'price_desc') sortOption = { price: -1 };
    if (sort === 'popular') sortOption = { soldCount: -1, rating: -1, createdAt: -1 };
    if (sort === 'top_rating') sortOption = { rating: -1, numReviews: -1 };
    if (sort === 'top_sale') sortOption = { soldCount: -1 };

    const parsedPage = Math.max(Number(page) || 1, 1);
    const parsedLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);

    const [products, total] = await Promise.all([
      Product.find(filter)
        .populate('seller', 'name isSellerVerifiedBadge sellerApplication.storeName sellerApplication.photoUrl')
        .sort(sortOption)
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit),
      Product.countDocuments(filter)
    ]);

    res.json({
      products: products.map((p) => {
        const obj = p.toObject();
        // Phase 4 — computed at read time so an expired sale never
        // advertises a discount it no longer honours.
        obj.saleActive = isSaleActive(p);
        obj.effectivePrice = effectivePrice(p);
        return { ...obj, reviews: (p.reviews || []).map(publicReview) };
      }),
      total,
      page: parsedPage,
      totalPages: Math.ceil(total / parsedLimit)
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getSuggestions = async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json([]);

    const products = await Product.find({
      isApproved: true,
      isActive: true,
      name: { $regex: q, $options: 'i' }
    })
      .select('name _id')
      .limit(8);

    res.json(products);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getProductById = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id)
      .populate('seller', 'name isSellerVerifiedBadge sellerApplication.storeName sellerApplication.photoUrl');
    if (!product || !product.isApproved) return res.status(404).json({ message: 'Not found' });
    res.json({
      ...product.toObject(),
      saleActive: isSaleActive(product),
      effectivePrice: effectivePrice(product),
      reviews: (product.reviews || []).map(publicReview)
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.updateProduct = async (req, res) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, seller: req.user._id });
    if (!product) return res.status(404).json({ message: 'Not found' });

    // Normalize common fields coming from multipart/form-data
    if (req.body.price !== undefined && req.body.price !== null && req.body.price !== '') {
      req.body.price = Number(req.body.price);
    }
    if (req.body.salePercent !== undefined && req.body.salePercent !== null && req.body.salePercent !== '') {
      req.body.salePercent = Number(req.body.salePercent);
    }
    if (req.body.discountPrice !== undefined) {
      // allow clearing discount price by sending empty string
      if (req.body.discountPrice === '' || req.body.discountPrice === null) req.body.discountPrice = null;
      else req.body.discountPrice = Number(req.body.discountPrice);
    }
    if (req.body.colors !== undefined) req.body.colors = normalizeList(req.body.colors);
    if (req.body.sizes !== undefined) req.body.sizes = normalizeList(req.body.sizes);
    if (req.body.accessories !== undefined) req.body.accessories = normalizeList(req.body.accessories);
    if (req.body.weightPrices !== undefined) req.body.weightPrices = normalizeWeightPrices(req.body.weightPrices);

    if (req.body.category !== undefined) {
      const normalizedCategory = normalizeSellerCategory(req.body.category);
      if (!normalizedCategory) {
        return res.status(400).json({
          message: `Category must be one of: ${SELLER_ALLOWED_CATEGORIES.join(', ')}`
        });
      }
      req.body.category = normalizedCategory;
    }

    if (req.body.salePercent !== undefined && req.body.salePercent !== null && Number(req.body.salePercent) > 100) {
      return res.status(400).json({ message: 'Sale percentage cannot exceed 100' });
    }

    if (
      req.body.discountPrice !== undefined
      && req.body.discountPrice !== null
      && Number(req.body.discountPrice) > Number(req.body.price ?? product.price)
    ) {
      return res.status(400).json({ message: 'Discount price cannot be greater than base price' });
    }

    await processUploads(req);
    const { photoUrls, videoData } = getUploadedMedia(req);
    const bodyPhotos = normalizeList(req.body.photos || req.body.images);
    const mergedPhotos = [...photoUrls, ...bodyPhotos];

    if (mergedPhotos.length > 3) {
      return res.status(400).json({ message: 'You can upload up to 3 photos only' });
    }

    if (videoData && videoData.size > 10 * 1024 * 1024) {
      return res.status(400).json({ message: 'Video must be 10 MB or smaller' });
    }

    const bodyVideoUrl = typeof req.body.videoUrl === 'string' ? req.body.videoUrl.trim() : '';
    if (videoData && bodyVideoUrl) {
      return res.status(400).json({ message: 'Please provide only one video for the product' });
    }

    // Explicit allowlist (mirrors adminUpdateProduct, minus isApproved /
    // isActive, which a seller must never set). NEVER copy seller, rating,
    // numReviews, soldCount, reviews, isApproved or isActive from req.body.
    // photos/images/video are handled separately below via mergedPhotos.
    const SELLER_UPDATE_FIELDS = [
      'name',
      'description',
      'saleType',
      'price',
      'salePercent',
      'discountPrice',
      'category',
      'brand',
      'specifications',
      'colors',
      'sizes',
      'accessories',
      'preorderStartAt',
      'preorderEndAt',
      'saleStartAt',
      'saleEndAt',
      'weightPrices',
      'stock',
      'isOutOfStock'
    ];
    const updates = {};
    SELLER_UPDATE_FIELDS.forEach((field) => {
      if (req.body[field] !== undefined) updates[field] = req.body[field];
    });

    // Keep stock / isOutOfStock in sync, as adminUpdateProduct does.
    if (updates.isOutOfStock !== undefined) {
      updates.isOutOfStock = Boolean(updates.isOutOfStock);
      if (updates.isOutOfStock) updates.stock = 0;
      else if (updates.stock === undefined && product.stock === 0) updates.stock = 9999;
    } else if (updates.stock !== undefined) {
      updates.stock = Number(updates.stock);
      updates.isOutOfStock = updates.stock <= 0;
    }

    Object.assign(product, updates);
    if (mergedPhotos.length) {
      product.photos = mergedPhotos;
      product.images = mergedPhotos;
    }
    if (videoData || bodyVideoUrl) {
      product.video = videoData || { url: bodyVideoUrl, originalName: '', mimeType: '', size: 0 };
    }
    product.isApproved = false; // Needs re-approval
    await product.save();
    res.json({ message: 'Product updated, pending approval', product });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.adminGetAllProducts = async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const parsedPage = Math.max(Number(page) || 1, 1);
    const parsedLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);

    const [products, total] = await Promise.all([
      Product.find()
        .populate('seller', 'name isSellerVerifiedBadge sellerApplication.storeName sellerApplication.photoUrl')
        .sort({ createdAt: -1 })
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit),
      Product.countDocuments()
    ]);

    // Shape matches the public product list pattern ({products, total,
    // page, totalPages}); the admin dashboard's normalizeList already
    // reads payload['products'], so existing callers keep working.
    res.json({
      products,
      total,
      page: parsedPage,
      totalPages: Math.ceil(total / parsedLimit)
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.adminUpdateProduct = async (req, res) => {
  try {
    const allowedFields = [
      'name',
      'description',
      'saleType',
      'price',
      'salePercent',
      'discountPrice',
      'category',
      'brand',
      'specifications',
      'colors',
      'sizes',
      'accessories',
      'preorderStartAt',
      'preorderEndAt',
      'saleStartAt',
      'saleEndAt',
      'photos',
      'video',
      'images',
      'isApproved',
      'isActive',
      'stock',
      'isOutOfStock',
      // Phase 4 — admin-only: OpenBazar Choice + flash-sale per-user limit.
      // (Deliberately NOT in SELLER_UPDATE_FIELDS: sellers must never
      // mark their own products as Choice.)
      'isChoice',
      'choiceFastDelivery',
      'flashSalePerUserLimit'
    ];
    const updates = {};

    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) updates[field] = req.body[field];
    });

    if (updates.isChoice !== undefined) updates.isChoice = Boolean(updates.isChoice);
    if (updates.choiceFastDelivery !== undefined) updates.choiceFastDelivery = Boolean(updates.choiceFastDelivery);
    if (updates.flashSalePerUserLimit !== undefined && updates.flashSalePerUserLimit !== null && updates.flashSalePerUserLimit !== '') {
      updates.flashSalePerUserLimit = Number(updates.flashSalePerUserLimit);
    }

    const existingProduct = await Product.findById(req.params.id);
    if (!existingProduct) return res.status(404).json({ message: 'Not found' });

    // Handle stock / isOutOfStock sync
    if (updates.isOutOfStock !== undefined) {
      updates.isOutOfStock = Boolean(updates.isOutOfStock);
      if (updates.isOutOfStock) updates.stock = 0;
      else if (updates.stock === undefined && existingProduct.stock === 0) updates.stock = 9999;
    } else if (updates.stock !== undefined) {
      updates.stock = Number(updates.stock);
      updates.isOutOfStock = updates.stock <= 0;
    }

    // Convert numeric fields to numbers for proper validation
    if (updates.price !== undefined) updates.price = Number(updates.price);
    if (updates.salePercent !== undefined) updates.salePercent = Number(updates.salePercent);
    if (updates.discountPrice !== undefined && updates.discountPrice !== null) {
      updates.discountPrice = Number(updates.discountPrice);
    }

    const nextPrice = updates.price ?? existingProduct.price;
    const nextDiscount = updates.discountPrice ?? existingProduct.discountPrice;
    const nextSalePercent = updates.salePercent ?? existingProduct.salePercent;
    
    if (nextSalePercent !== null && nextSalePercent !== undefined && Number(nextSalePercent) > 100) {
      return res.status(400).json({ message: 'Sale percentage cannot exceed 100' });
    }

    // Auto-calculate discount price if salePercent is set but discountPrice is not
    if (nextSalePercent > 0 && (updates.salePercent !== undefined)) {
      const autoCalculatedDiscount = Math.max(0, Number((Number(nextPrice) * (1 - Number(nextSalePercent) / 100)).toFixed(2)));
      updates.discountPrice = autoCalculatedDiscount;
    }

    const finalDiscount = updates.discountPrice ?? nextDiscount;
    const finalPrice = Number(nextPrice);

    if (finalDiscount !== null && finalDiscount !== undefined && Number(finalDiscount) > finalPrice) {
      return res.status(400).json({ message: `Discount price (${finalDiscount}) cannot be greater than base price (${finalPrice})` });
    }

    const product = await Product.findByIdAndUpdate(
      req.params.id,
      updates,
      { new: true, runValidators: true }
    ).populate('seller', 'name isSellerVerifiedBadge sellerApplication.storeName sellerApplication.photoUrl');

    res.json({ message: 'Product updated by admin', product });
  } catch (err) {
    if (err?.name === 'ValidationError' || err?.name === 'CastError') {
      return res.status(400).json({ message: err.message || 'Invalid product data' });
    }
    return res.status(500).json({ message: err.message || 'Server error' });
  }
};

exports.adminBulkUpdateProducts = async (req, res) => {
  try {
    const { updates } = req.body;
    if (!Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({ message: 'No product updates provided' });
    }

    const updatedProducts = [];
    for (const item of updates) {
      const productId = item._id || item.id;
      if (!productId) continue;

      const product = await Product.findById(productId);
      if (!product) continue;

      const fields = [
        'saleType', 'price', 'salePercent', 'discountPrice',
        'saleStartAt', 'saleEndAt', 'isApproved', 'isActive',
        'stock', 'isOutOfStock',
        // Phase 4 — admin-only Choice flags (see adminUpdateProduct).
        'isChoice', 'choiceFastDelivery', 'flashSalePerUserLimit'
      ];

      fields.forEach((f) => {
        if (item[f] !== undefined) product[f] = item[f];
      });

      if (item.isOutOfStock !== undefined) {
        product.isOutOfStock = Boolean(item.isOutOfStock);
        if (product.isOutOfStock) product.stock = 0;
        else if (product.stock === 0) product.stock = 9999;
      } else if (item.stock !== undefined) {
        product.stock = Number(item.stock);
        product.isOutOfStock = product.stock <= 0;
      }

      // Auto-calc discount
      if (item.salePercent !== undefined && Number(item.salePercent) > 0) {
        const basePrice = Number(product.price) || 0;
        product.discountPrice = Math.max(0, Number((basePrice * (1 - Number(item.salePercent) / 100)).toFixed(2)));
      }

      await product.save();
      updatedProducts.push(product);
    }

    res.json({ message: `Successfully updated ${updatedProducts.length} product(s)`, products: updatedProducts });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Bulk update failed' });
  }
};

exports.adminDeleteProduct = async (req, res) => {
  try {
    const product = await Product.findByIdAndDelete(req.params.id);
    if (!product) return res.status(404).json({ message: 'Not found' });
    res.json({ message: 'Product deleted by admin' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.deleteProduct = async (req, res) => {
  try {
    const product = await Product.findOneAndDelete({ _id: req.params.id, seller: req.user._id });
    if (!product) return res.status(404).json({ message: 'Not found' });
    res.json({ message: 'Product deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.addOrUpdateReview = async (req, res) => {
  try {
    const { rating, comment, orderId, email, phone, name } = req.body;
    const numericRating = Number(rating);

    if (!numericRating || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({ message: 'Rating must be between 1 and 5' });
    }

    const product = await Product.findById(req.params.id);
    if (!product || !product.isApproved || !product.isActive) {
      return res.status(404).json({ message: 'Product not found' });
    }

    let canReview = false;
    let reviewKey = null;
    let reviewerName = '';
    let reviewerEmail = '';
    let reviewerPhone = '';

    if (req.user?._id) {
      const Order = require('../models/Order');
      const orders = await Order.find({ user: req.user._id }).select('products status');
      canReview = orders.some((order) =>
        order.status === 'delivered'
        && Array.isArray(order.products)
        && order.products.some((item) => item.product && item.product.toString() === product._id.toString())
      );
      reviewKey = { user: req.user._id };
      reviewerName = req.user.name;
    } else if (orderId && email && phone) {
      const Order = require('../models/Order');
      const order = await Order.findById(orderId).select('products status guestCustomer');
      if (order) {
        // Guest must prove BOTH the email AND the phone on the delivered order.
        const matchesContact =
          String(order.guestCustomer?.email || '').toLowerCase() === String(email || '').toLowerCase()
          && String(order.guestCustomer?.phone || '').trim() === String(phone || '').trim();
        const matchesName = !name || String(order.guestCustomer?.name || '').toLowerCase() === String(name || '').toLowerCase();
        const containsProduct = Array.isArray(order.products) && order.products.some((item) => item.product && item.product.toString() === product._id.toString());
        canReview = matchesContact && matchesName && containsProduct && order.status === 'delivered';
        reviewKey = { orderId: order._id };
        reviewerName = order.guestCustomer?.name || name || 'Guest Buyer';
        reviewerEmail = order.guestCustomer?.email || String(email || '').toLowerCase();
        reviewerPhone = order.guestCustomer?.phone || String(phone || '').trim();
      }
    }

    if (!canReview || !reviewKey) {
      return res.status(403).json({ message: 'You can only review a product after purchasing and using it.' });
    }

    const existingReview = product.reviews.find((rev) => {
      if (req.user?._id) return rev.user && rev.user.toString() === req.user._id.toString();
      return reviewKey.orderId && rev.orderId && rev.orderId.toString() === reviewKey.orderId.toString();
    });

    if (existingReview) {
      existingReview.rating = numericRating;
      existingReview.comment = comment || '';
      // The delivered-order gate above passed again for this edit, so the
      // review stays verified.
      existingReview.verified = true;
      existingReview.createdAt = new Date();
    } else {
      product.reviews.push({
        user: req.user?._id || null,
        orderId: reviewKey.orderId || null,
        name: reviewerName || name || 'Guest Buyer',
        email: reviewerEmail,
        phone: reviewerPhone,
        rating: numericRating,
        comment: comment || '',
        // canReview above is true only with a delivered order for this
        // product (guest: BOTH email and phone matched), so this review
        // is verified by construction.
        verified: true
      });
    }

    product.numReviews = product.reviews.length;
    product.rating = product.numReviews
      ? product.reviews.reduce((sum, rev) => sum + rev.rating, 0) / product.numReviews
      : 0;

    await product.save();
    res.json({
      message: existingReview ? 'Review updated' : 'Review added',
      rating: product.rating,
      numReviews: product.numReviews,
      reviews: product.reviews.map(publicReview)
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};
