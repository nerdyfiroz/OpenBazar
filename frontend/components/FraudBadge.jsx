import { useState } from 'react';

// Fraud badge + detail (admin / seller ONLY — never rendered on buyer pages).
// Outlook tokens: deep green #14532D (brand-700), mango orange #EA580C
// (mango-500), paper #FFFBF2, Hind Siliguri (site font).
//
// Risk colours: low = green, medium = amber, high = red, no-history = grey.
// A low score only flags the order — it never blocks or cancels it.

const RISK_STYLE = {
  low: 'bg-green-100 text-green-800 border-green-200',
  medium: 'bg-amber-100 text-amber-800 border-amber-200',
  high: 'bg-red-100 text-red-800 border-red-200',
  'no-history': 'bg-slate-100 text-slate-600 border-slate-200'
};

const RISK_LABEL = {
  low: 'Low risk',
  medium: 'Medium risk',
  high: 'High risk',
  'no-history': 'No history'
};

export const FRAUD_ADVICE = 'Low success rate — confirm by phone call and take advance before dispatching.';

export function FraudBadge({ fraudCheck }) {
  const risk = fraudCheck?.risk || 'no-history';
  const rate = fraudCheck?.successRate;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${RISK_STYLE[risk] || RISK_STYLE['no-history']}`}
      title={
        risk === 'no-history'
          ? 'No previous OpenBazar orders for this phone number yet.'
          : `Delivery success rate ${rate ?? '—'}% across ${fraudCheck?.totalOrders ?? 0} previous order(s).`
      }
    >
      <span aria-hidden="true">{risk === 'low' ? '✓' : risk === 'high' ? '!' : risk === 'medium' ? '!' : '–'}</span>
      {RISK_LABEL[risk] || 'No history'}
      {rate != null && ` · ${rate}%`}
    </span>
  );
}

export function FraudCheckDetail({ fraudCheck, orderId, token, apiBase, onUpdated }) {
  const [current, setCurrent] = useState(fraudCheck || null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  const recheck = async () => {
    if (!orderId || !token || !apiBase) return;
    setChecking(true);
    setError('');
    try {
      const res = await fetch(`${apiBase}/orders/${orderId}/fraud-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Re-check failed');
      setCurrent(data.fraudCheck || null);
      onUpdated?.(data.fraudCheck || null);
    } catch (err) {
      setError(err.message || 'Re-check failed');
    } finally {
      setChecking(false);
    }
  };

  if (!current) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-[#FFFBF2] p-4 text-xs">
        <p className="font-bold text-slate-700">Fraud check: not run for this order yet.</p>
        <p className="mt-1 text-slate-500">Orders placed before this feature was added have no check stored.</p>
        {orderId && (
          <button
            type="button"
            onClick={recheck}
            disabled={checking}
            className="mt-3 rounded-xl bg-[#14532D] px-4 py-2 text-xs font-black text-white hover:opacity-90 disabled:opacity-50"
          >
            {checking ? 'Checking…' : 'Run fraud check'}
          </button>
        )}
        {error && <p className="mt-2 font-bold text-red-600">{error}</p>}
      </div>
    );
  }

  const needsAdvice = current.risk === 'high' || current.risk === 'medium';

  return (
    <div className="rounded-2xl border border-slate-200 bg-[#FFFBF2] p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-black uppercase tracking-wider text-[#14532D]">Delivery fraud check</p>
        <FraudBadge fraudCheck={current} />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl bg-white border border-slate-100 p-2.5">
          <p className="text-[10px] font-bold uppercase text-slate-400">Previous orders</p>
          <p className="text-base font-black text-slate-900">{current.totalOrders ?? 0}</p>
        </div>
        <div className="rounded-xl bg-white border border-slate-100 p-2.5">
          <p className="text-[10px] font-bold uppercase text-slate-400">Delivered</p>
          <p className="text-base font-black text-green-700">{current.delivered ?? 0}</p>
        </div>
        <div className="rounded-xl bg-white border border-slate-100 p-2.5">
          <p className="text-[10px] font-bold uppercase text-slate-400">Cancelled / returned</p>
          <p className="text-base font-black text-red-700">{current.cancelled ?? 0}</p>
        </div>
        <div className="rounded-xl bg-white border border-slate-100 p-2.5">
          <p className="text-[10px] font-bold uppercase text-slate-400">Success rate</p>
          <p className="text-base font-black text-slate-900">
            {current.successRate != null ? `${current.successRate}%` : '—'}
          </p>
        </div>
      </div>

      {current.perCourier?.length ? (
        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-100 bg-white">
          <table className="min-w-full text-xs">
            <thead>
              <tr className="border-b bg-slate-50 text-left text-slate-500">
                <th className="px-3 py-2">Courier</th>
                <th className="px-3 py-2">Orders</th>
                <th className="px-3 py-2">Delivered</th>
                <th className="px-3 py-2">Cancelled</th>
                <th className="px-3 py-2">Success</th>
              </tr>
            </thead>
            <tbody>
              {current.perCourier.map((row) => (
                <tr key={row.courier} className="border-b last:border-0">
                  <td className="px-3 py-2 font-bold text-slate-800">{row.courier}</td>
                  <td className="px-3 py-2">{row.orders ?? 0}</td>
                  <td className="px-3 py-2">{row.delivered ?? 0}</td>
                  <td className="px-3 py-2">{row.cancelled ?? 0}</td>
                  <td className="px-3 py-2 font-bold">{row.successRate != null ? `${row.successRate}%` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-3 text-slate-500">
          No per-courier breakdown — no previous order for this number was ever assigned a courier.
        </p>
      )}

      {needsAdvice && (
        <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 font-bold text-amber-800">
          {FRAUD_ADVICE}
        </p>
      )}
      {current.risk === 'no-history' && (
        <p className="mt-3 text-slate-500">No previous orders for this number yet — treat as a new buyer.</p>
      )}

      <p className="mt-3 text-[11px] text-slate-400">
        Phone {current.phone || '—'} · Source:{' '}
        {current.source === 'internal+courier' ? 'Internal history + courier data' : 'Internal OpenBazar history only'}
        {current.checkedAt ? ` · Checked ${new Date(current.checkedAt).toLocaleString('en-BD')}` : ''}
      </p>

      {orderId && (
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={recheck}
            disabled={checking}
            className="rounded-xl bg-[#14532D] px-4 py-2 text-xs font-black text-white hover:opacity-90 disabled:opacity-50"
          >
            {checking ? 'Checking…' : 'Re-check'}
          </button>
          {error && <span className="font-bold text-red-600">{error}</span>}
        </div>
      )}
    </div>
  );
}

export default FraudBadge;
