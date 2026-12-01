import { useState } from 'react';
import Link from 'next/link';
import MarketplaceLayout from '../../components/MarketplaceLayout';
import { useStore } from '../../components/StoreProvider';
import SEO from '../../components/SEO';
import { getApiBase } from '../../utils/apiBase';
import { FraudBadge, FraudCheckDetail } from '../../components/FraudBadge';

const API_BASE = getApiBase();

// Standalone fraud-check tool — ADMIN / SELLER ONLY (never linked from, or
// visible on, any buyer page). Enter a phone number and get the same
// breakdown as on an order, without creating an order.
// Data source: internal OpenBazar order history first. Courier APIs
// (SteadFast / Pathao / RedX / PaperFly) are only consulted when their keys
// are configured — today they are not, so results are internal-only.
export default function FraudCheckToolPage() {
  const store = useStore();
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  const token = store?.token || (typeof window !== 'undefined'
    ? (localStorage.getItem('ob_token') || localStorage.getItem('token'))
    : null);
  const role = store?.user?.role || null;
  const allowed = role === 'admin' || role === 'seller';

  const checkPhone = async (e) => {
    if (e) e.preventDefault();
    if (!token) {
      setMessage('Please sign in as an admin or seller to use this tool.');
      return;
    }
    const value = phone.trim();
    if (!value) {
      setMessage('Enter a Bangladesh mobile number (01XXXXXXXXX).');
      return;
    }
    setLoading(true);
    setMessage('');
    setResult(null);
    try {
      const res = await fetch(`${API_BASE}/fraud-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ phone: value })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Fraud check failed');
      setResult(data.fraudCheck || null);
    } catch (err) {
      setMessage(err.message || 'Fraud check failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <MarketplaceLayout>
      <SEO title="Fraud Check Tool — OpenBazar" description="Look up a buyer phone number before dispatching" canonical="/admin/fraud-check" noindex />

      <main className="mx-auto max-w-3xl px-4 py-8 md:px-6 space-y-6">
        <div>
          <Link
            href={role === 'seller' ? '/seller/dashboard' : '/admin/dashboard'}
            className="text-xs font-bold text-[#14532D] hover:underline"
          >
            ← Back to dashboard
          </Link>
          <h1 className="mt-2 text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
            Fraud Check Tool
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Look up a buyer&apos;s delivery history before you dispatch. Admin and seller only —
            buyers never see this. A low score only flags the order; it never blocks it.
          </p>
        </div>

        {!allowed && role && (
          <p className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">
            This tool is for admins and sellers only.
          </p>
        )}

        <form
          onSubmit={checkPhone}
          className="rounded-3xl border border-slate-200 bg-[#FFFBF2] p-5 shadow-sm space-y-3"
        >
          <label className="block text-xs font-black uppercase tracking-wider text-[#14532D]">
            Buyer mobile number
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              className="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-900 outline-none focus:border-[#14532D]"
              placeholder="e.g. 01712345678"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={loading || !allowed}
            />
            <button
              type="submit"
              disabled={loading || !allowed}
              className="rounded-xl bg-[#14532D] px-5 py-2.5 text-sm font-black text-white hover:opacity-90 disabled:opacity-50"
            >
              {loading ? 'Checking…' : 'Check number'}
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Accepts 01XXXXXXXXX, +8801XXXXXXXXX or 8801XXXXXXXXX. Checked against previous
            OpenBazar orders for this number.
          </p>
        </form>

        {message && (
          <p className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">
            {message}
          </p>
        )}

        {result && (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="text-sm font-bold text-slate-700">Result for {result.phone}</span>
              <FraudBadge fraudCheck={result} />
            </div>
            <FraudCheckDetail
              key={`${result.phone}-${result.checkedAt || ''}`}
              fraudCheck={result}
            />
          </div>
        )}
      </main>
    </MarketplaceLayout>
  );
}
