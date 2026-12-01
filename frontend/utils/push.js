// Push notifications — STUB, not configured (Phase 4).
// OpenBazar has no push service wired up: no VAPID keys, no push
// subscription endpoint, no notification server. This module exists so
// the service worker and the install prompt can ask one question —
// "is push configured?" — and always get an honest "no" until Firoz
// provides VAPID keys and a push backend. Do NOT claim push works in
// the UI. To enable it later: set NEXT_PUBLIC_VAPID_PUBLIC_KEY, add a
// POST /api/push/subscribe endpoint, and implement the subscribe flow
// here; the service worker already handles a `push` event gracefully
// (it shows nothing when no subscription exists).
export function isPushConfigured() {
  return Boolean(
    typeof process !== 'undefined' &&
    process.env &&
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  );
}

export function pushStatusText() {
  return isPushConfigured()
    ? 'Push notifications are available.'
    : 'Push notifications are not configured yet — the app works fully without them.';
}

// Deliberately a no-op until push is configured. Never silently
// subscribes, never invents a subscription.
export async function subscribeToPush() {
  if (!isPushConfigured()) {
    return { ok: false, message: 'Push notifications are not configured yet.' };
  }
  return { ok: false, message: 'Push subscription is not implemented yet.' };
}

export default { isPushConfigured, pushStatusText, subscribeToPush };
