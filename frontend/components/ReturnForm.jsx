import { useMemo, useState } from 'react';
import { getApiBase } from '../utils/apiBase';

const API_BASE = getApiBase();

// Return window: 7 DAYS from delivery (terms §7 "Returns & Refunds").
// The window is enforced server-side from the order's delivered
// statusHistory entry; this helper only decides whether to show the
// button. Do NOT change the window to 14 days without a decision — the
// 7-day window is still unverified against the live site copy.
export const RETURN_WINDOW_DAYS = 7;
const RETURN_WINDOW_MS = RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export function deliveredInfo(order) {
  const entries = (order?.statusHistory || []).filter((h) => h.status === 'delivered');
  const deliveredAt = entries.length
    ? new Date(entries[entries.length - 1].changedAt)
    : (order?.status === 'delivered' && order?.updatedAt ? new Date(order.updatedAt) : null);
  if (!deliveredAt || Number.isNaN(deliveredAt.getTime())) return { deliveredAt: null, daysLeft: 0, withinWindow: false };
  const elapsed = Date.now() - deliveredAt.getTime();
  const daysLeft = Math.max(0, Math.ceil((RETURN_WINDOW_MS - elapsed) / (24 * 60 * 60 * 1000)));
  return { deliveredAt, daysLeft, withinWindow: elapsed <= RETURN_WINDOW_MS };
}

const RETURN_STATUS_STYLE = {
  requested: 'bg-yellow-100 text-yellow-700 border-yellow-200',
  approved: 'bg-brand-100 text-brand-700 border-brand-200',
  rejected: 'bg-red-100 text-red-700 border-red-200',
  received: 'bg-cyan-100 text-cyan-700 border-cyan-200',
  refunded: 'bg-green-100 text-green-700 border-green-200'
};

const RETURN_STATUS_LABEL = {
  requested: '↩ Return requested',
  approved: '✅ Return approved',
  rejected: '❌ Return rejected',
  received: '📦 Return received',
  refunded: '💸 Refunded'
};

export function ReturnStatusBadge({ ret }) {
  if (!ret) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold ${RETURN_STATUS_STYLE[ret.status] || 'bg-slate-100 text-slate-600 border-slate-200'}`}>
      {RETURN_STATUS_LABEL[ret.status] || ret.status}
    </span>
  );
}

export const RETURN_REASONS = [
  ['damaged', 'Damaged'],
  ['defective', 'Defective / not working'],
  ['wrong-item', 'Wrong item delivered'],
  ['not-as-described', 'Not as described'],
  ['change-of-mind', 'Changed my mind'],
  ['other', 'Other']
];

// Small return-request form. Photos are optional links (one URL per line) —
// there is deliberately NO new upload flow here.
export default function ReturnRequestForm({ order, token, guestPhone, onSubmitted, onCancel }) {
  const items = order?.products || [];
  const [selected, setSelected] = useState(() =>
    items.map((item) => ({ product: item.product?._id || item.product, qty: Number(item.quantity || 1), checked: true }))
  );
  const [reason, setReason] = useState('defective');
  const [condition, setCondition] = useState('');
  const [photoText, setPhotoText] = useState('');
  const [phone, setPhone] = useState(guestPhone || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const info = useMemo(() => deliveredInfo(order), [order]);
  const isGuest = !token;

  const toggleItem = (idx) => {
    setSelected((prev) => prev.map((s, i) => (i === idx ? { ...s, checked: !s.checked } : s)));
  };
  const setQty = (idx, qty) => {
    setSelected((prev) => prev.map((s, i) => (i === idx ? { ...s, qty } : s)));
  };

  const submit = async () => {
    const chosen = selected.filter((s) => s.checked).map((s) => ({ product: s.product, qty: Number(s.qty) || 1 }));
    if (!chosen.length) {
      setError('Select at least one item to return.');
      return;
    }
    if (isGuest && !String(phone).trim()) {
      setError('Enter the phone number used for this order.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/returns`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          orderId: order._id,
          items: chosen,
          reason,
          condition,
          photos: photoText.split('\n').map((p) => p.trim()).filter(Boolean),
          ...(isGuest ? { phone: String(phone).trim() } : {})
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Failed to request return');
      onSubmitted?.(data.return);
    } catch (err) {
      setError(err.message || 'Failed to request return');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mt-3 rounded-2xl border border-brand-200 bg-paper p-4">
      <p className="text-sm font-bold text-brand-700">↩ Request a return</p>
      <p className="mt-0.5 text-xs text-slate-500">
        Returns are accepted within {RETURN_WINDOW_DAYS} days of delivery
        {info.deliveredAt ? ` — ${info.daysLeft} day${info.daysLeft === 1 ? '' : 's'} left for this order.` : '.'}
      </p>

      <div className="mt-3 space-y-2">
        {items.map((item, i) => {
          const prod = item.product || {};
          const name = item.name || prod.name || 'Product';
          const maxQty = Number(item.quantity || 1);
          return (
            <label key={i} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
              <input type="checkbox" checked={selected[i]?.checked ?? true} onChange={() => toggleItem(i)} className="h-4 w-4 accent-[#14532D]" />
              <span className="flex-1 font-semibold text-slate-700">{name}</span>
              <span className="text-xs text-slate-500">Qty</span>
              <input
                type="number" min="1" max={maxQty} value={selected[i]?.qty ?? maxQty}
                disabled={!selected[i]?.checked}
                onChange={(e) => setQty(i, Math.max(1, Math.min(maxQty, Number(e.target.value) || 1)))}
                className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-sm outline-none disabled:opacity-40"
              />
              <span className="text-xs text-slate-400">/ {maxQty}</span>
            </label>
          );
        })}
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-bold text-slate-600">Reason</label>
          <select value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none">
            {RETURN_REASONS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>
        {isGuest && (
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-600">Phone number on the order</label>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none" />
          </div>
        )}
      </div>

      <div className="mt-3">
        <label className="mb-1 block text-xs font-bold text-slate-600">Condition of the item(s) (optional)</label>
        <textarea value={condition} onChange={(e) => setCondition(e.target.value)} rows={2} maxLength={500} placeholder="e.g. Unused, in original packaging" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none" />
      </div>

      <div className="mt-3">
        <label className="mb-1 block text-xs font-bold text-slate-600">Photo links (optional, one URL per line, max 5)</label>
        <textarea value={photoText} onChange={(e) => setPhotoText(e.target.value)} rows={2} placeholder="https://…" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none" />
      </div>

      {error && <p className="mt-2 text-xs font-semibold text-red-600">{error}</p>}

      <div className="mt-3 flex gap-2">
        <button onClick={submit} disabled={submitting} className="rounded-xl bg-[#14532D] px-4 py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50">
          {submitting ? 'Submitting…' : 'Submit return request'}
        </button>
        {onCancel && (
          <button onClick={onCancel} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
