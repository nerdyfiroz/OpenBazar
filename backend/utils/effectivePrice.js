// Effective (sale) price — single source of truth, backend side.
// A sale price is LIVE only inside its window. Outside the window the
// product sells at its base price, even if discountPrice / salePercent
// are still stored on the document (Phase 4: prices must revert
// automatically when a flash sale ends — nothing reverts them by hand).
// Mirrors frontend/utils/price.js — keep the two in sync.

function isSaleActive(product, now = new Date()) {
  if (!product) return false;
  const nowMs = new Date(now).getTime();
  const hasDiscount =
    (product.discountPrice != null && Number(product.discountPrice) < Number(product.price)) ||
    Number(product.salePercent || 0) > 0;
  if (!hasDiscount) return false;
  if (product.saleStartAt && new Date(product.saleStartAt).getTime() > nowMs) return false;
  if (product.saleEndAt && new Date(product.saleEndAt).getTime() < nowMs) return false;
  return true;
}

// The price a buyer actually pays right now. When a sale is active the
// stored discountPrice wins; otherwise fall back to salePercent, then
// the base price. Never returns a sale price outside the sale window.
function effectivePrice(product, now = new Date()) {
  const base = Number(product.price || 0);
  if (!isSaleActive(product, now)) return base;
  if (product.discountPrice != null && Number(product.discountPrice) >= 0) {
    return Math.min(base, Number(product.discountPrice));
  }
  if (Number(product.salePercent || 0) > 0) {
    return Math.max(0, Number((base * (1 - Number(product.salePercent) / 100)).toFixed(2)));
  }
  return base;
}

// Mongo filter fragment: sale window is open right now (null dates =
// no bound, kept for legacy products created before windows existed).
function saleWindowFilter(now = new Date()) {
  return {
    $and: [
      { $or: [{ saleStartAt: null }, { saleStartAt: { $lte: now } }] },
      { $or: [{ saleEndAt: null }, { saleEndAt: { $gte: now } }] }
    ]
  };
}

module.exports = { isSaleActive, effectivePrice, saleWindowFilter };
