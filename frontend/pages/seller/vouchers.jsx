import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import MarketplaceLayout from '../../components/MarketplaceLayout';
import SEO from '../../components/SEO';
import { useStore } from '../../components/StoreProvider';
import { getApiBase } from '../../utils/apiBase';

const API_BASE = getApiBase();

// Seller vouchers (Phase 4): a seller creates vouchers that discount
// ONLY their own products. kind is forced to 'seller' and the seller to
// the logged-in account server-side — a seller can never create a
// platform voucher or scope one to another seller.
export default function SellerVouchers() {
  const router = useRouter();
  const { token, user } = useStore();
  const [vouchers, setVouchers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({
    code: '', type: 'percentage', value: '', minOrderAmount: 0, maxDiscount: '',
    usageLimit: '', minItemCount: '', perUserLimit: '', maxUsers: '',
    startsAt: '', expiresAt: '', isActive: true, collectible: false
  });

  const activeToken = token || (typeof window !== 'undefined' ? (localStorage.getItem('ob_token') || localStorage.getItem('token')) : null);

  const load = async () => {
    if (!activeToken) { router.push('/login'); return; }
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/coupons/seller/mine`, {
        headers: { Authorization: `Bearer ${activeToken}` }
      });
      const data = await res.json();
      setVouchers(Array.isArray(data) ? data : []);
    } catch {
      setVouchers([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [activeToken]);

  const resetForm = () => {
    setEditingId(null);
    setForm({
      code: '', type: 'percentage', value: '', minOrderAmount: 0, maxDiscount: '',
      usageLimit: '', minItemCount: '', perUserLimit: '', maxUsers: '',
      startsAt: '', expiresAt: '', isActive: true, collectible: false
    });
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      const payload = {
        ...form,
        value: Number(form.value || 0),
        minOrderAmount: Number(form.minOrderAmount || 0),
        maxDiscount: form.maxDiscount === '' ? null : Number(form.maxDiscount),
        usageLimit: form.usageLimit === '' ? null : Number(form.usageLimit),
        minItemCount: form.minItemCount === '' ? 0 : Number(form.minItemCount),
        perUserLimit: form.perUserLimit === '' ? null : Number(form.perUserLimit),
        maxUsers: form.maxUsers === '' ? null : Number(form.maxUsers),
        startsAt: form.startsAt || undefined,
        expiresAt: form.expiresAt || undefined
      };
      const res = await fetch(
        editingId ? `${API_BASE}/coupons/seller/${editingId}` : `${API_BASE}/coupons/seller`,
        {
          method: editingId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
          body: JSON.stringify(payload)
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to save voucher');
      setMessage(editingId ? 'Voucher updated.' : 'Voucher created — it discounts only your products.');
      resetForm();
      load();
    } catch (err) {
      setMessage(err.message || 'Failed to save voucher');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (v) => {
    setEditingId(v._id);
    const toLocal = (d) => {
      if (!d) return '';
      const date = new Date(d);
      const pad = (n) => String(n).padStart(2, '0');
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    };
    setForm({
      code: v.code || '', type: v.type || 'percentage', value: v.value ?? '',
      minOrderAmount: v.minOrderAmount ?? 0, maxDiscount: v.maxDiscount ?? '',
      usageLimit: v.usageLimit ?? '', minItemCount: v.minItemCount ?? '',
      perUserLimit: v.perUserLimit ?? '', maxUsers: v.maxUsers ?? '',
      startsAt: toLocal(v.startsAt), expiresAt: toLocal(v.expiresAt),
      isActive: Boolean(v.isActive), collectible: Boolean(v.collectible)
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const remove = async (id) => {
    if (!confirm('Delete this voucher?')) return;
    const res = await fetch(`${API_BASE}/coupons/seller/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${activeToken}` }
    });
    const data = await res.json();
    setMessage(data.message || 'Voucher deleted');
    load();
  };

  const set = (field) => (e) => setForm((p) => ({
    ...p, [field]: e.target.type === 'checkbox' ? e.target.checked : e.target.value
  }));

  const input = {
    width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10,
    border: '1.5px solid rgba(148,163,184,0.35)', background: '#FFFBF2', fontSize: 13.5, color: '#1E293B'
  };

  return (
    <MarketplaceLayout>
      <SEO title="My Vouchers — Seller — OpenBazar" description="Create seller vouchers for your own products." canonical="/seller/vouchers" noindex />
      <div style={{ minHeight: '100vh', background: '#FFFBF2', paddingBottom: 60 }}>
        <div style={{ background: 'linear-gradient(135deg, #14532D, #EA580C)', padding: '24px' }}>
          <div style={{ maxWidth: 1000, margin: '0 auto' }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 900, color: '#fff' }}>🎟️ My Seller Vouchers</h1>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: 'rgba(255,255,255,0.85)', lineHeight: 1.6 }}>
              Vouchers you create here discount <strong>only your products</strong> — never another seller&apos;s items
              and never the whole order. Buyers can collect them from the Voucher Centre if you mark them collectible.
            </p>
          </div>
        </div>

        <div style={{ maxWidth: 1000, margin: '0 auto', padding: '24px 16px' }}>
          {message && (
            <p style={{ margin: '0 0 16px', padding: '12px 16px', borderRadius: 12, fontSize: 13.5, fontWeight: 600, background: 'rgba(20,83,45,0.07)', border: '1px solid rgba(20,83,45,0.15)', color: '#14532D' }}>
              {message}
            </p>
          )}

          <form onSubmit={submit} style={{ background: '#fff', borderRadius: 16, border: '1.5px solid rgba(20,83,45,0.12)', padding: 20, marginBottom: 24 }}>
            <h2 style={{ margin: '0 0 16px', fontSize: 15, fontWeight: 800, color: '#1E293B' }}>
              {editingId ? 'Edit voucher' : 'Create a voucher for your products'}
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: '#14532D' }}>CODE *</label>
                <input style={input} value={form.code} onChange={set('code')} placeholder="e.g. MYSHOP10" required />
              </div>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: '#14532D' }}>TYPE</label>
                <select style={input} value={form.type} onChange={set('type')}>
                  <option value="percentage">Percentage %</option>
                  <option value="fixed">Fixed ৳</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: '#14532D' }}>VALUE *</label>
                <input style={input} type="number" min="0" value={form.value} onChange={set('value')} required />
              </div>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: '#14532D' }}>MIN. ORDER ৳</label>
                <input style={input} type="number" min="0" value={form.minOrderAmount} onChange={set('minOrderAmount')} />
              </div>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: '#14532D' }}>MAX DISCOUNT ৳</label>
                <input style={input} type="number" min="0" value={form.maxDiscount} onChange={set('maxDiscount')} placeholder="No cap" />
              </div>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: '#14532D' }}>TOTAL USES</label>
                <input style={input} type="number" min="1" value={form.usageLimit} onChange={set('usageLimit')} placeholder="Unlimited" />
              </div>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: '#14532D' }}>PER-USER LIMIT</label>
                <input style={input} type="number" min="1" value={form.perUserLimit} onChange={set('perUserLimit')} placeholder="Unlimited" />
              </div>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: '#14532D' }}>STARTS AT</label>
                <input style={input} type="datetime-local" value={form.startsAt} onChange={set('startsAt')} />
              </div>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: '#14532D' }}>EXPIRES AT</label>
                <input style={input} type="datetime-local" value={form.expiresAt} onChange={set('expiresAt')} />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 16, marginTop: 14, flexWrap: 'wrap' }}>
              <label style={{ fontSize: 13, fontWeight: 700, color: '#1E293B', display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
                <input type="checkbox" checked={form.isActive} onChange={set('isActive')} /> Active
              </label>
              <label style={{ fontSize: 13, fontWeight: 700, color: '#1E293B', display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
                <input type="checkbox" checked={form.collectible} onChange={set('collectible')} /> Collectible — show in the Voucher Centre
              </label>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button
                type="submit" disabled={saving}
                style={{ border: 'none', borderRadius: 12, background: '#14532D', color: '#fff', padding: '11px 20px', fontSize: 13.5, fontWeight: 800, cursor: 'pointer' }}
              >
                {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create voucher'}
              </button>
              {editingId && (
                <button
                  type="button" onClick={resetForm}
                  style={{ borderRadius: 12, border: '1.5px solid rgba(20,83,45,0.25)', background: '#fff', color: '#14532D', padding: '11px 20px', fontSize: 13.5, fontWeight: 800, cursor: 'pointer' }}
                >
                  Cancel edit
                </button>
              )}
            </div>
          </form>

          {loading ? (
            <p style={{ color: '#64748b' }}>Loading your vouchers…</p>
          ) : vouchers.length === 0 ? (
            <p style={{ color: '#64748b', fontSize: 14 }}>You have no seller vouchers yet. Create one above.</p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
              {vouchers.map((v) => (
                <div key={v._id} style={{ background: '#fff', borderRadius: 16, border: '1.5px solid rgba(20,83,45,0.12)', padding: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontFamily: 'monospace', fontWeight: 900, color: '#14532D' }}>{v.code}</span>
                    <span style={{ fontSize: 11, fontWeight: 800, color: v.isActive ? '#15803d' : '#64748b' }}>
                      {v.isActive ? '● Active' : '○ Inactive'}
                    </span>
                  </div>
                  <p style={{ margin: '10px 0 0', fontSize: 15, fontWeight: 800, color: '#1E293B' }}>
                    {v.type === 'percentage' ? `${v.value}% OFF` : `৳${v.value} OFF`}
                    {v.maxDiscount ? ` (up to ৳${v.maxDiscount})` : ''}
                  </p>
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748b' }}>
                    Used {v.usedCount || 0}{v.usageLimit ? ` / ${v.usageLimit}` : ' times'} · Min. order ৳{v.minOrderAmount || 0}
                    {v.collectible ? ' · Collectible' : ''}
                  </p>
                  <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                    <button type="button" onClick={() => startEdit(v)} style={{ flex: 1, borderRadius: 10, border: '1.5px solid #14532D', background: '#fff', color: '#14532D', padding: '8px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}>Edit</button>
                    <button type="button" onClick={() => remove(v._id)} style={{ flex: 1, borderRadius: 10, border: '1.5px solid #dc2626', background: '#fff', color: '#dc2626', padding: '8px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}>Delete</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </MarketplaceLayout>
  );
}
