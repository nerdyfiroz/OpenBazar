import Link from 'next/link';
import { useEffect, useState } from 'react';
import MarketplaceLayout from '../components/MarketplaceLayout';
import SEO from '../components/SEO';
import { useStore } from '../components/StoreProvider';
import { getApiBase } from '../utils/apiBase';

const API_BASE = getApiBase();

function formatExpiry(expiresAt) {
  if (!expiresAt) return '';
  const diff = new Date(expiresAt) - Date.now();
  if (diff <= 0) return 'Expired';
  const days = Math.floor(diff / 86400000);
  if (days >= 1) return days === 1 ? 'Expires tomorrow' : `Expires in ${days} days`;
  const hours = Math.floor(diff / 3600000);
  return hours <= 1 ? 'Expires in under 1 hour' : `Expires in ${hours} hours`;
}

// Voucher Centre (Phase 4): collectible vouchers — platform vouchers
// from OpenBazar and seller vouchers for specific shops. Collecting
// saves a voucher to My Vouchers; it does NOT redeem it. At checkout
// at most 1 platform + 1 seller voucher can be applied per order, and
// every voucher is re-validated server-side at order time.
export default function VoucherCentre() {
  const { token, applyCoupon } = useStore();
  const [vouchers, setVouchers] = useState([]);
  const [collected, setCollected] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [message, setMessage] = useState('');
  const [applying, setApplying] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/coupons/voucher-centre`);
      const data = await res.json();
      setVouchers(Array.isArray(data) ? data : []);
      if (token) {
        const mine = await fetch(`${API_BASE}/coupons/my-vouchers`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (mine.ok) {
          const mineData = await mine.json();
          setCollected(new Set((Array.isArray(mineData) ? mineData : []).map((v) => v.code)));
        }
      }
    } catch {
      setVouchers([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [token]);

  const collect = async (code) => {
    if (!token) {
      setMessage('Log in to collect vouchers — you can still type a code at checkout without an account.');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/coupons/${code}/collect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Could not collect voucher');
      setCollected((prev) => new Set(prev).add(code));
      setMessage(data.alreadyCollected ? `${code} is already in your collection.` : `${code} collected! Find it in My Vouchers.`);
    } catch (err) {
      setMessage(err.message || 'Could not collect voucher');
    }
  };

  const applyNow = async (code) => {
    setApplying(code);
    const result = await applyCoupon(code);
    setApplying('');
    setMessage(result.ok ? `${code} applied to your cart.` : (result.message || 'Could not apply voucher'));
  };

  const shown = vouchers.filter((v) => filter === 'all' || v.kind === filter);
  const platformCount = vouchers.filter((v) => v.kind === 'platform').length;
  const sellerCount = vouchers.filter((v) => v.kind === 'seller').length;

  return (
    <MarketplaceLayout>
      <SEO title="Voucher Centre — OpenBazar" description="Collect platform and seller vouchers. Apply up to 1 platform + 1 seller voucher per order." canonical="/vouchers" />

      <div style={{ minHeight: '100vh', background: '#FFFBF2', paddingBottom: 60 }}>
        <div style={{ background: 'linear-gradient(135deg, #14532D, #EA580C)', padding: '28px 24px' }}>
          <div style={{ maxWidth: 1000, margin: '0 auto' }}>
            <h1 style={{ margin: 0, fontSize: 24, fontWeight: 900, color: '#fff' }}>🎟️ Voucher Centre</h1>
            <p style={{ margin: '6px 0 0', fontSize: 13.5, color: 'rgba(255,255,255,0.85)', lineHeight: 1.6 }}>
              Collect vouchers and save them to My Vouchers. Apply up to <strong>1 platform + 1 seller voucher</strong> per
              order at checkout. Platform vouchers discount your whole order; seller vouchers discount only that
              seller&apos;s items. Every voucher is checked again by the server when you place the order.
            </p>
            <div style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {[
                { key: 'all', label: `All vouchers (${vouchers.length})` },
                { key: 'platform', label: `Platform (${platformCount})` },
                { key: 'seller', label: `Seller (${sellerCount})` },
              ].map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFilter(f.key)}
                  style={{
                    border: 'none', borderRadius: 999, padding: '8px 16px', fontSize: 12.5, fontWeight: 800,
                    cursor: 'pointer', background: filter === f.key ? '#fff' : 'rgba(255,255,255,0.2)',
                    color: filter === f.key ? '#14532D' : '#fff',
                  }}
                >
                  {f.label}
                </button>
              ))}
              <Link
                href="/user/dashboard"
                style={{
                  borderRadius: 999, padding: '8px 16px', fontSize: 12.5, fontWeight: 800,
                  background: 'rgba(255,255,255,0.2)', color: '#fff', textDecoration: 'none',
                }}
              >
                My Vouchers →
              </Link>
            </div>
          </div>
        </div>

        <div style={{ maxWidth: 1000, margin: '0 auto', padding: '24px 16px' }}>
          {message && (
            <p style={{
              margin: '0 0 16px', padding: '12px 16px', borderRadius: 12, fontSize: 13.5, fontWeight: 600,
              background: 'rgba(20,83,45,0.07)', border: '1px solid rgba(20,83,45,0.15)', color: '#14532D',
            }}>
              {message}
            </p>
          )}

          {loading ? (
            <p style={{ color: '#64748b', fontSize: 14 }}>Loading vouchers…</p>
          ) : shown.length === 0 ? (
            <div style={{ background: '#fff', borderRadius: 16, border: '1.5px solid rgba(20,83,45,0.10)', padding: 32, textAlign: 'center' }}>
              <p style={{ fontSize: 32, margin: 0 }}>🎟️</p>
              <p style={{ fontSize: 15, fontWeight: 800, color: '#1E293B', margin: '12px 0 4px' }}>No collectible vouchers right now</p>
              <p style={{ fontSize: 13, color: '#64748b', margin: 0 }}>
                Check back soon — or type a promo code directly at checkout if you have one.
              </p>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}>
              {shown.map((v) => {
                const isCollected = collected.has(v.code);
                const sellerName = v.seller?.sellerApplication?.storeName || v.seller?.name || '';
                return (
                  <div
                    key={v.code}
                    style={{
                      background: '#fff', borderRadius: 16, border: '1.5px solid rgba(20,83,45,0.12)',
                      padding: 18, boxShadow: '0 2px 12px rgba(20,83,45,0.06)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{
                        fontFamily: 'monospace', fontWeight: 900, fontSize: 15, color: '#14532D',
                        background: 'rgba(20,83,45,0.07)', border: '1px dashed rgba(20,83,45,0.35)',
                        borderRadius: 8, padding: '6px 10px',
                      }}>
                        {v.code}
                      </span>
                      <span style={{
                        fontSize: 10.5, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.5px',
                        background: v.kind === 'seller' ? 'rgba(234,88,12,0.1)' : 'rgba(20,83,45,0.08)',
                        color: v.kind === 'seller' ? '#EA580C' : '#14532D',
                        borderRadius: 999, padding: '4px 8px', whiteSpace: 'nowrap',
                      }}>
                        {v.kind === 'seller' ? 'Seller voucher' : 'Platform voucher'}
                      </span>
                    </div>

                    <p style={{ margin: '12px 0 0', fontSize: 17, fontWeight: 900, color: '#1E293B' }}>
                      {v.type === 'percentage' ? `${v.value}% OFF` : `৳${v.value} OFF`}
                      {v.maxDiscount ? <span style={{ fontSize: 12, fontWeight: 700, color: '#64748b' }}> (up to ৳{v.maxDiscount})</span> : null}
                    </p>
                    <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b', lineHeight: 1.6 }}>
                      {v.kind === 'seller'
                        ? `Only on ${sellerName || 'this seller'}’s items in your order.`
                        : 'Applies to your whole order.'}
                      {Number(v.minOrderAmount) > 0 ? ` Min. order ৳${v.minOrderAmount}.` : ''}
                      {Number(v.minItemCount) > 0 ? ` Min. ${v.minItemCount} item(s).` : ''}
                    </p>
                    <p style={{ margin: '8px 0 0', fontSize: 11.5, fontWeight: 700, color: '#EA580C' }}>
                      {formatExpiry(v.expiresAt)}
                      {v.usageLimit ? ` · ${Math.max(0, v.usageLimit - (v.usedCount || 0))} of ${v.usageLimit} uses left` : ''}
                    </p>

                    <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                      <button
                        type="button"
                        onClick={() => collect(v.code)}
                        disabled={isCollected}
                        style={{
                          flex: 1, borderRadius: 10, border: '1.5px solid #14532D',
                          background: isCollected ? 'rgba(20,83,45,0.08)' : '#14532D',
                          color: isCollected ? '#14532D' : '#fff',
                          padding: '9px 10px', fontSize: 12.5, fontWeight: 800, cursor: isCollected ? 'default' : 'pointer',
                        }}
                      >
                        {isCollected ? '✓ Collected' : 'Collect'}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyNow(v.code)}
                        disabled={applying === v.code}
                        style={{
                          flex: 1, borderRadius: 10, border: '1.5px solid #EA580C',
                          background: '#fff', color: '#EA580C',
                          padding: '9px 10px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer',
                        }}
                      >
                        {applying === v.code ? 'Applying…' : 'Apply to cart'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <p style={{ marginTop: 24, fontSize: 12, color: '#64748b', lineHeight: 1.7, textAlign: 'center' }}>
            Voucher rules: at most 1 platform + 1 seller voucher per order · seller vouchers only discount that
            seller&apos;s items · usage limits and expiry are enforced by the server at checkout · collecting a
            voucher never spends it.
          </p>
        </div>
      </div>
    </MarketplaceLayout>
  );
}
