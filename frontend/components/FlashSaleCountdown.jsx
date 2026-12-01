import { useEffect, useState } from 'react';

// Live countdown to a sale end time. Ticks every second and stops at
// 00:00:00 — the sale price is gone by then (the price helpers already
// revert to the base price once saleEndAt passes).
export function formatCountdown(endsAt) {
  if (!endsAt) return null;
  const diff = Math.max(0, new Date(endsAt).getTime() - Date.now());
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export default function FlashSaleCountdown({ endsAt, compact = false }) {
  const [text, setText] = useState(() => formatCountdown(endsAt));

  useEffect(() => {
    const update = () => setText(formatCountdown(endsAt));
    update();
    const iv = setInterval(update, 1000);
    return () => clearInterval(iv);
  }, [endsAt]);

  if (!endsAt || text === null) return null;
  if (text === '00:00:00') {
    return (
      <span style={{ fontSize: compact ? 11 : 12, fontWeight: 800, color: '#64748b' }}>
        Sale ended
      </span>
    );
  }
  return (
    <span
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4,
        fontSize: compact ? 11 : 12, fontWeight: 800, color: '#EA580C',
        background: 'rgba(234,88,12,0.08)', border: '1px solid rgba(234,88,12,0.25)',
        borderRadius: 999, padding: compact ? '2px 8px' : '4px 10px',
        fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
      }}
      title={`Flash sale ends at ${new Date(endsAt).toLocaleString()}`}
    >
      ⚡ Ends in {text}
    </span>
  );
}
