// Single source of truth for delivery fees / SLAs / free-delivery threshold.
// Values are unchanged from the existing site — this file only makes every
// page say the same thing. Do not change fees here without updating the
// backend/cart/checkout logic that charges them.
export const DELIVERY = {
  dhaka: { fee: 70, label: 'Dhaka', sla: '24h', slaLong: 'Delivery in 24 hours' },
  outsideDhaka: { fee: 120, label: 'Outside Dhaka', sla: '48–72h', slaLong: 'Delivery in 48–72 hours' },
  freeDeliveryMinItems: 4,
  threeItemDiscountPercent: 70,
  // Phase 4 — OpenBazar Choice: free delivery on 3+ Choice items in the
  // same order (the general rule stays: free on 4+ items).
  choiceFreeDeliveryMinItems: 3,
};

export function deliveryFeeFor(area) {
  return area === 'dhaka' ? DELIVERY.dhaka.fee : DELIVERY.outsideDhaka.fee;
}

// Single delivery-charge calculation for the frontend. Mirrors
// backend/controllers/orderController.js calculateDeliveryCharge —
// the backend re-computes it at order time and is authoritative.
export function deliveryChargeFor({ division, totalItems = 0, choiceItems = 0 }) {
  const base = deliveryFeeFor(String(division || '').trim().toLowerCase() === 'dhaka' ? 'dhaka' : 'outside');
  if (totalItems <= 0) return 0;
  if (totalItems >= DELIVERY.freeDeliveryMinItems || choiceItems >= DELIVERY.choiceFreeDeliveryMinItems) return 0;
  if (totalItems >= 3) return Number((base * (1 - DELIVERY.threeItemDiscountPercent / 100)).toFixed(2));
  return base;
}

export function deliveryLine(area) {
  const d = area === 'dhaka' ? DELIVERY.dhaka : DELIVERY.outsideDhaka;
  return `${d.label}: ৳${d.fee} (${d.sla})`;
}

export const DELIVERY_SUMMARY = `Dhaka ৳70 / 24h · Outside Dhaka ৳120 / 48–72h · Free delivery on ${DELIVERY.freeDeliveryMinItems}+ items · Free delivery on ${DELIVERY.choiceFreeDeliveryMinItems}+ OpenBazar Choice items`;

export default DELIVERY;
