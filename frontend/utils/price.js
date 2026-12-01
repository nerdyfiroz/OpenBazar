// Effective (sale) price — frontend mirror of backend/utils/effectivePrice.js.
// A sale price is LIVE only inside its window. Outside the window the
// product sells at its base price, even if discountPrice / salePercent
// are still stored on the document. Keep the two files in sync.
export function isSaleActive(product, now = new Date()) {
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

export function effectivePrice(product, now = new Date()) {
  const base = Number(product?.price || 0);
  if (!isSaleActive(product, now)) return base;
  if (product.discountPrice != null && Number(product.discountPrice) >= 0) {
    return Math.min(base, Number(product.discountPrice));
  }
  if (Number(product.salePercent || 0) > 0) {
    return Math.max(0, Number((base * (1 - Number(product.salePercent) / 100)).toFixed(2)));
  }
  return base;
}

// The server may already attach these; fall back to computing them.
export function saleActiveOf(product) {
  if (typeof product?.saleActive === 'boolean') return product.saleActive;
  return isSaleActive(product);
}

export function effectivePriceOf(product) {
  if (typeof product?.effectivePrice === 'number') return Number(product.effectivePrice);
  return effectivePrice(product);
}

export default effectivePrice;
