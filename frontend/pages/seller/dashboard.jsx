import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { FraudBadge, FraudCheckDetail } from '../../components/FraudBadge';
import MarketplaceLayout from '../../components/MarketplaceLayout';
import SEO from '../../components/SEO';
import { resolveImageSrc } from '../../utils/resolveImageSrc';
import SmartImage from '../../components/SmartImage';
import { useStore } from '../../components/StoreProvider';
import { getApiBase, safeJson } from '../../utils/apiBase';

const API_BASE = getApiBase();
const CATEGORIES = [
  'Electronics', 'Fashion', 'Beauty', 'Home & Living',
  'Sports', 'Toys', 'Grocery', 'Food'
];

const blankForm = {
  name: '', description: '', category: '', brand: '', price: '',
  saleType: 'regular', salePercent: '', discountPrice: '',
  preorderStartAt: '', preorderEndAt: '', saleStartAt: '', saleEndAt: '',
  colors: '', sizes: '', accessories: '', specifications: '',
  stock: '100', // Default 100 units; set to 9999 for unlimited
  weightPrices: []
};

// ─── Status badge colours ────────────────────────────────────────────────────
const STATUS_COLOR = {
  pending: 'bg-yellow-100 text-yellow-700',
  paid: 'bg-brand-100 text-brand-700',
  confirmed: 'bg-mango-100 text-mango-700',
  processing: 'bg-purple-100 text-purple-700',
  shipped: 'bg-cyan-100 text-cyan-700',
  delivered: 'bg-green-100 text-green-700',
  cancelled: 'bg-red-100 text-red-700'
};

const blankFlashForm = {
  productId: '', requestedDiscount: '', requestedPrice: '',
  proposedStartAt: '', proposedEndAt: '', sellerNote: '', perUserLimit: ''
};

export default function SellerDashboard() {
  const { user } = useStore();
  const [token, setToken] = useState(null);
  const [tab, setTab] = useState('overview'); // overview | products | orders | add | flash
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [orderStats, setOrderStats] = useState({ totalOrders: 0, totalRevenue: 0, totalSold: 0, totalCommission: 0, totalNet: 0, commissionRate: 0 });
  const [payoutData, setPayoutData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [userProfile, setUserProfile] = useState(null);

  // ── kyc state ──
  const blankKyc = {
    storeName: '', realName: '', idType: 'national-id', idNumber: '', bankDetails: '', phoneNumber: ''
  };
  const [kycForm, setKycForm] = useState(blankKyc);
  const [kycFiles, setKycFiles] = useState({ idDocument: null, photo: null, faceVerification: null });
  const [kycMsg, setKycMsg] = useState('');
  const [kycSubmitting, setKycSubmitting] = useState(false);

  // ── flash sale state ──
  const [flashApps, setFlashApps] = useState([]);
  const [flashForm, setFlashForm] = useState(blankFlashForm);
  const [flashSubmitting, setFlashSubmitting] = useState(false);
  const [flashMsg, setFlashMsg] = useState('');
  const setFF = (key, val) => setFlashForm((p) => ({ ...p, [key]: val }));

  // ── product form state ──
  const [form, setForm] = useState(blankForm);
  const [photos, setPhotos] = useState([]);
  const [video, setVideo] = useState(null);
  const [editingId, setEditingId] = useState(null);

  // ── delete confirm ──
  const [confirmDelete, setConfirmDelete] = useState(null);

  const setF = (key, val) => setForm((p) => ({ ...p, [key]: val }));

  const productStats = useMemo(() => ({
    total: products.length,
    approved: products.filter((p) => p.isApproved).length,
    pending: products.filter((p) => !p.isApproved).length
  }), [products]);

  const authHeader = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);

  // ── loaders ──────────────────────────────────────────────────────────────
  const loadProducts = async (tk) => {
    try {
      const res = await fetch(`${API_BASE}/products/seller/mine`, { headers: { Authorization: `Bearer ${tk}` } });
      const data = await res.json();
      setProducts(Array.isArray(data) ? data : []);
    } catch { setProducts([]); }
  };

  const loadOrders = async (tk) => {
    try {
      const res = await fetch(`${API_BASE}/orders/seller`, { headers: { Authorization: `Bearer ${tk}` } });
      const data = await res.json();
      setOrders(Array.isArray(data.orders) ? data.orders : []);
      if (data.stats) setOrderStats(data.stats);
    } catch { setOrders([]); }
  };

  // ── payouts: pending balance + history + per-order gross/commission/net ──
  const loadPayouts = async (tk) => {
    try {
      const res = await fetch(`${API_BASE}/payouts/seller`, { headers: { Authorization: `Bearer ${tk}` } });
      const data = await res.json();
      if (res.ok) setPayoutData(data);
    } catch { /* payouts section stays empty; orders still load */ }
  };

  const loadProfile = async (tk) => {
    try {
      const res = await fetch(`${API_BASE}/auth/me`, { headers: { Authorization: `Bearer ${tk}` } });
      const data = await res.json();
      setUserProfile(data);
      if (data.sellerApplication) {
        setKycForm({
          storeName: data.sellerApplication.storeName || '',
          realName: data.sellerApplication.realName || '',
          idType: data.sellerApplication.idType || 'national-id',
          idNumber: data.sellerApplication.idNumber || '',
          bankDetails: data.sellerApplication.bankDetails || '',
          phoneNumber: data.sellerApplication.phoneNumber || ''
        });
      }
    } catch { /* ignore */ }
  };

  const loadFlashApps = async (tk) => {
    try {
      const res = await fetch(`${API_BASE}/flash-sale/mine`, { headers: { Authorization: `Bearer ${tk}` } });
      const data = await res.json();
      setFlashApps(Array.isArray(data.applications) ? data.applications : []);
    } catch { setFlashApps([]); }
  };

  useEffect(() => {
    const tk = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    setToken(tk);
    if (tk) {
      Promise.all([loadProducts(tk), loadOrders(tk), loadPayouts(tk), loadFlashApps(tk), loadProfile(tk)]).then(() => setLoading(false));
    } else {
      router.push('/login');
    }
  }, []);

  // ── submit product (create or edit) ──────────────────────────────────────
  const submitProduct = async (e) => {
    e.preventDefault();
    if (!token) return setMsg('Please login as a seller first.');

    setSubmitting(true);
    setMsg('');
    try {
      const fd = new FormData();
      Object.entries({
        ...form,
        price: Number(form.price),
        salePercent: form.salePercent === '' ? 0 : Number(form.salePercent),
        discountPrice: form.discountPrice === '' ? '' : Number(form.discountPrice),
        colors: form.colors, sizes: form.sizes, accessories: form.accessories
      }).forEach(([k, v]) => {
        if (v === '' || v === null || v === undefined) return;
        if (k === 'weightPrices') {
          // FormData can't send arrays/objects directly; send as JSON.
          fd.append('weightPrices', JSON.stringify(Array.isArray(v) ? v : []));
          return;
        }
        fd.append(k, v);
      });

      photos.slice(0, 3).forEach((f) => fd.append('photos', f));
      if (video) fd.append('video', video);

      const url = editingId ? `${API_BASE}/products/${editingId}` : `${API_BASE}/products`;
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, { method, headers: authHeader, body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed');

      setMsg(data.message || (editingId ? 'Product updated' : 'Product submitted for approval'));
      setForm(blankForm); setPhotos([]); setVideo(null); setEditingId(null);
      setTab('products');
      await loadProducts(token);
    } catch (err) {
      setMsg(err.message || 'Failed to save product');
    } finally { setSubmitting(false); }
  };

  // ── delete ────────────────────────────────────────────────────────────────
  const deleteProduct = async (id) => {
    try {
      const res = await fetch(`${API_BASE}/products/${id}`, { method: 'DELETE', headers: authHeader });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setMsg('Product deleted.');
      setProducts((p) => p.filter((x) => x._id !== id));
    } catch (err) { setMsg(err.message || 'Delete failed'); }
    setConfirmDelete(null);
  };

  // ── start edit ────────────────────────────────────────────────────────────
  const startEdit = (p) => {
    setForm({
      name: p.name || '', description: p.description || '',
      category: p.category || '', brand: p.brand || '',
      price: p.price ?? '', saleType: p.saleType || 'regular',
      salePercent: p.salePercent ?? '', discountPrice: p.discountPrice ?? '',
      preorderStartAt: p.preorderStartAt ? p.preorderStartAt.slice(0, 16) : '',
      preorderEndAt: p.preorderEndAt ? p.preorderEndAt.slice(0, 16) : '',
      saleStartAt: p.saleStartAt ? p.saleStartAt.slice(0, 16) : '',
      saleEndAt: p.saleEndAt ? p.saleEndAt.slice(0, 16) : '',
      colors: (p.colors || []).join(', '), sizes: (p.sizes || []).join(', '),
      accessories: (p.accessories || []).join(', '), specifications: p.specifications || '',
      stock: String(p.stock ?? 100),
      weightPrices: p.weightPrices || []
    });
    setEditingId(p._id);
    setPhotos([]); setVideo(null);
    setTab('add');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ── flash sale submit ─────────────────────────────────────────────────────
  const submitFlashApp = async (e) => {
    e.preventDefault();
    if (!token) return setFlashMsg('Please login first.');
    setFlashSubmitting(true);
    setFlashMsg('');
    try {
      const res = await fetch(`${API_BASE}/flash-sale/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          productId: flashForm.productId,
          requestedDiscount: Number(flashForm.requestedDiscount),
          requestedPrice: Number(flashForm.requestedPrice),
          proposedStartAt: flashForm.proposedStartAt,
          proposedEndAt: flashForm.proposedEndAt,
          sellerNote: flashForm.sellerNote,
          // Phase 4 — optional per-customer limit at the flash sale price.
          perUserLimit: flashForm.perUserLimit === '' ? null : Number(flashForm.perUserLimit)
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed');
      setFlashMsg('✅ ' + (data.message || 'Application submitted!'));
      setFlashForm(blankFlashForm);
      await loadFlashApps(token);
    } catch (err) {
      setFlashMsg(err.message);
    } finally {
      setFlashSubmitting(false);
    }
  };

  const submitKyc = async (e) => {
    e.preventDefault();
    setKycSubmitting(true);
    setKycMsg('');

    try {
      const formData = new FormData();
      Object.entries(kycForm).forEach(([k, v]) => formData.append(k, v));
      if (kycFiles.idDocument) formData.append('idDocument', kycFiles.idDocument);
      if (kycFiles.photo) formData.append('photo', kycFiles.photo);
      if (kycFiles.faceVerification) formData.append('faceVerification', kycFiles.faceVerification);

      const res = await fetch(`${API_BASE}/auth/seller/apply`, {
        method: 'POST',
        headers: authHeader,
        body: formData
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.errors?.[0]?.msg || 'Failed to update documents');

      setKycMsg('Profile and documents updated successfully!');
      loadProfile(token);
    } catch (err) {
      setKycMsg(err.message);
    } finally {
      setKycSubmitting(false);
    }
  };

  const withdrawFlashApp = async (id) => {
    if (!confirm('Withdraw this application?')) return;
    try {
      const res = await fetch(`${API_BASE}/flash-sale/${id}`, { method: 'DELETE', headers: authHeader });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setFlashMsg('Application withdrawn.');
      await loadFlashApps(token);
    } catch (err) {
      setFlashMsg(err.message || 'Failed to withdraw.');
    }
  };

  const updateOrderStatus = async (orderId, newStatus) => {
    if (!token) return;
    try {
      let res = await fetch(`${API_BASE}/orders/seller/${orderId}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: newStatus })
      });
      if (res.status === 404 && user?.role === 'admin') {
        res = await fetch(`${API_BASE}/orders/admin/${orderId}/status`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ status: newStatus })
        });
      }
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.message || 'Failed to update order status');
      setMsg(`✅ Order status updated to ${newStatus.toUpperCase()}`);
      setOrders((prev) => prev.map((o) => (o._id === orderId ? { ...o, status: newStatus } : o)));
      loadOrders(token);
    } catch (err) {
      setMsg(err.message || 'Failed to update order status');
    }
  };

  return (
    <MarketplaceLayout>
      <SEO title="Seller Dashboard" description="Manage your OpenBazar store, orders and payouts." canonical="/seller/dashboard" noindex />
      <main className="mx-auto max-w-7xl px-4 py-8">

        {/* Header */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-black">Seller Dashboard</h1>
            <p className="mt-1 text-sm text-slate-500">Manage your products, track sales and orders.</p>
          </div>
          {editingId && (
            <button onClick={() => { setEditingId(null); setForm(blankForm); setTab('products'); }}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50">
              ✕ Cancel Edit
            </button>
          )}
        </div>

        {msg && (
          <div className="mb-4 rounded-xl border border-mango-100 bg-mango-50 px-4 py-3 text-sm text-mango-700 flex justify-between items-center">
            <span>{msg}</span>
            <button className="ml-3 text-mango-500 hover:text-mango-600" onClick={() => setMsg('')}>✕</button>
          </div>
        )}

        {/* Tabs */}
        <div className="flex flex-wrap gap-6 border-b border-slate-200 px-6 font-semibold text-slate-500">
          {['overview', 'products', 'orders', 'payouts', 'add', 'flash', 'kyc'].map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`border-b-2 py-4 ${tab === t ? 'border-mango-500 text-mango-600' : 'border-transparent hover:text-slate-800'}`}
            >
              {t === 'overview' && '📊 Overview'}
              {t === 'products' && '📦 My Products'}
              {t === 'orders' && `🛒 Orders (${orders.length})`}
              {t === 'payouts' && '💰 Payouts'}
              {t === 'add' && '➕ Add Product'}
              {t === 'flash' && '⚡ Flash Sale'}
              {t === 'kyc' && '🏪 Store & KYC'}
            </button>
          ))}
          {/* Phase 4 — seller vouchers live on their own page. */}
          <Link
            href="/seller/vouchers"
            className="ml-auto border-b-2 border-transparent py-4 text-brand-700 hover:text-brand-800 font-bold whitespace-nowrap"
          >
            🎟️ My Vouchers
          </Link>
        </div>

        {/* ── OVERVIEW ─────────────────────────────────────────────────────── */}
        {tab === 'overview' && (
          <div className="space-y-6 pt-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <StatCard label="Total Products" value={productStats.total} color="bg-mango-500" />
              <StatCard label="Approved" value={productStats.approved} color="bg-green-500" />
              <StatCard label="Pending" value={productStats.pending} color="bg-yellow-500" />
              <StatCard label="Total Orders" value={orderStats.totalOrders} color="bg-brand-500" />
              <StatCard label="Units Sold" value={orderStats.totalSold} color="bg-purple-500" />
              <StatCard label="Revenue" value={`৳${Number(orderStats.totalRevenue).toFixed(0)}`} color="bg-emerald-500" />
            </div>

            {/* Payout summary — gross / commission / net are your own items only */}
            <div className="rounded-2xl border border-[#14532D]/20 bg-[#FFFBF2] p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#14532D]">Payouts</h2>
                  <p className="text-xs text-slate-500">
                    Earnings count only your own items on delivered + paid orders, minus the {Number(payoutData?.commissionRate ?? orderStats.commissionRate ?? 0)}% commission.
                    {Number(payoutData?.commissionRate ?? orderStats.commissionRate ?? 0) === 0 && ' Commission is 0% until the admin sets a rate.'}
                  </p>
                </div>
                <button onClick={() => setTab('payouts')} className="rounded-xl bg-[#14532D] px-4 py-2 text-xs font-bold text-white hover:opacity-90">
                  View Payouts →
                </button>
              </div>
              <div className="mt-4 grid gap-3 text-center sm:grid-cols-4">
                <div className="rounded-xl bg-white p-3 shadow-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Pending Balance</p>
                  <p className="mt-1 text-xl font-black text-[#14532D]">৳{Number(payoutData?.pendingBalance ?? 0).toFixed(2)}</p>
                </div>
                <div className="rounded-xl bg-white p-3 shadow-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Net Earnings</p>
                  <p className="mt-1 text-xl font-black text-slate-800">৳{Number(payoutData?.netEarnings ?? orderStats.totalNet ?? 0).toFixed(2)}</p>
                </div>
                <div className="rounded-xl bg-white p-3 shadow-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Commission</p>
                  <p className="mt-1 text-xl font-black text-slate-800">৳{Number(payoutData?.commissionTotal ?? orderStats.totalCommission ?? 0).toFixed(2)}</p>
                </div>
                <div className="rounded-xl bg-white p-3 shadow-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Already Paid Out</p>
                  <p className="mt-1 text-xl font-black text-slate-800">৳{Number(payoutData?.paidOut ?? 0).toFixed(2)}</p>
                </div>
              </div>
            </div>

            {/* Recent orders mini list */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-bold">Recent Orders</h2>
                <div className="flex items-center gap-3">
                  <Link href="/admin/fraud-check" className="rounded-xl bg-[#14532D] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">
                    🔍 Fraud Check Tool
                  </Link>
                  <button onClick={() => setTab('orders')} className="text-xs font-bold text-brand-700 hover:underline">
                    View All Orders ({orders.length}) →
                  </button>
                </div>
              </div>
              {orders.length === 0 ? (
                <p className="text-sm text-slate-500">No orders yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {orders.slice(0, 5).map((o) => (
                    <div key={o._id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                      <div>
                        <p className="font-bold text-slate-800">{o.customer?.name || 'Customer'}</p>
                        <p className="text-xs text-slate-500">{new Date(o.createdAt).toLocaleDateString()}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <p className="font-black text-mango-600">৳{Number(o.myRevenue || 0).toFixed(0)}</p>
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold uppercase ${STATUS_COLOR[o.status] || 'bg-slate-100 text-slate-600'}`}>
                          {o.status}
                        </span>
                        <FraudBadge fraudCheck={o.fraudCheck} />
                        {o.status === 'pending' && (
                          <button
                            onClick={() => updateOrderStatus(o._id, 'confirmed')}
                            className="rounded-lg bg-brand-700 px-3 py-1 text-xs font-bold text-white hover:bg-brand-800 shadow-xs"
                          >
                            ✅ Confirm
                          </button>
                        )}
                        <a
                          href={`/invoice/${o._id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                        >
                          📄 Invoice
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── PRODUCTS ─────────────────────────────────────────────────────── */}
        {tab === 'products' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm mt-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-bold">Your Products ({products.length})</h2>
              <div className="flex gap-2">
                <button onClick={() => loadProducts(token)} className="rounded-xl border px-4 py-2 text-sm font-semibold hover:bg-slate-50">Refresh</button>
                <button onClick={() => { setForm(blankForm); setEditingId(null); setTab('add'); }} className="rounded-xl bg-mango-500 px-4 py-2 text-sm font-semibold text-white hover:bg-mango-600">+ Add Product</button>
              </div>
            </div>
            {loading ? <p className="text-sm text-slate-500">Loading...</p>
              : !products.length ? <p className="text-sm text-slate-500">No products yet.</p>
              : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {products.map((p) => (
                    <article key={p._id} className="rounded-xl border border-slate-200 p-4 shadow-sm">
                      <div className="relative mb-3 h-40 w-full overflow-hidden rounded-lg bg-slate-100">
                        <SmartImage
                          src={resolveImageSrc(p.images?.[0] || p.photos?.[0])}
                          alt={p.name}
                          fill
                          sizes="(max-width: 768px) 100vw, 33vw"
                          className="object-cover"
                        />
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-semibold leading-tight">{p.name}</h3>
                          <p className="text-xs text-slate-500">{p.brand} · {p.category}</p>
                        </div>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${p.isApproved ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                          {p.isApproved ? 'Live' : 'Pending'}
                        </span>
                      </div>
                      <div className="mt-2 text-sm">
                        <p><strong>Price:</strong> ৳{Number(p.price || 0).toFixed(0)} {p.discountPrice ? `→ ৳${Number(p.discountPrice).toFixed(0)}` : ''}</p>
                        <p><strong>Sold:</strong> {p.soldCount || 0} units</p>
                      </div>
                      <div className="mt-3 flex gap-2">
                        <button onClick={() => startEdit(p)} className="flex-1 rounded-lg bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100">✏️ Edit</button>
                        <button onClick={() => setConfirmDelete(p._id)} className="flex-1 rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-100">🗑 Delete</button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
          </div>
        )}

        {/* ── ORDERS ───────────────────────────────────────────────────────── */}
        {tab === 'orders' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm mt-6">
            <h2 className="mb-4 text-xl font-bold">Orders ({orders.length})</h2>
            {orders.length === 0 ? <p className="text-sm text-slate-500">No orders yet.</p> : (
              <div className="space-y-3">
                {orders.map((o) => (
                  <OrderRow
                    key={o._id}
                    order={o}
                    token={token}
                    apiBase={API_BASE}
                    statusColor={STATUS_COLOR}
                    onMsg={setMsg}
                    onStatusUpdate={updateOrderStatus}
                    onFraudUpdate={(orderId, fc) => setOrders((prev) => prev.map((ord) => (ord._id === orderId ? { ...ord, fraudCheck: fc } : ord)))}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── PAYOUTS ──────────────────────────────────────────────────────── */}
        {tab === 'payouts' && (
          <div className="space-y-6 pt-6">
            <div className="rounded-2xl border border-[#14532D]/20 bg-[#FFFBF2] p-5 shadow-sm">
              <h2 className="text-xl font-bold text-[#14532D]">Payouts</h2>
              <p className="mt-1 text-xs text-slate-500">
                Payouts are paid by the admin outside OpenBazar (bKash / bank transfer) and recorded here — no money moves through this site.
                Your pending balance counts only your own items on delivered + paid orders, minus the {Number(payoutData?.commissionRate ?? 0)}% commission.
              </p>
              <div className="mt-4 grid gap-3 text-center sm:grid-cols-4">
                <div className="rounded-xl bg-white p-3 shadow-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Pending Balance</p>
                  <p className="mt-1 text-2xl font-black text-[#14532D]">৳{Number(payoutData?.pendingBalance ?? 0).toFixed(2)}</p>
                </div>
                <div className="rounded-xl bg-white p-3 shadow-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Gross Earnings</p>
                  <p className="mt-1 text-2xl font-black text-slate-800">৳{Number(payoutData?.grossEarnings ?? 0).toFixed(2)}</p>
                </div>
                <div className="rounded-xl bg-white p-3 shadow-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Commission ({Number(payoutData?.commissionRate ?? 0)}%)</p>
                  <p className="mt-1 text-2xl font-black text-slate-800">৳{Number(payoutData?.commissionTotal ?? 0).toFixed(2)}</p>
                </div>
                <div className="rounded-xl bg-white p-3 shadow-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Already Paid Out</p>
                  <p className="mt-1 text-2xl font-black text-slate-800">৳{Number(payoutData?.paidOut ?? 0).toFixed(2)}</p>
                </div>
              </div>
            </div>

            {/* Eligible orders — what the pending balance is made of */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-lg font-bold">Eligible Orders ({(payoutData?.eligibleOrders || []).length})</h3>
              <p className="mt-1 text-xs text-slate-500">Delivered + paid orders. Each row shows your gross, the commission, and your net for that order.</p>
              {!(payoutData?.eligibleOrders || []).length ? (
                <p className="mt-3 text-sm text-slate-500">No delivered + paid orders yet.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {(payoutData.eligibleOrders || []).map((o) => (
                    <div key={o._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 px-4 py-3 text-sm">
                      <div>
                        <p className="font-bold text-slate-800">#{String(o._id).slice(-8).toUpperCase()}</p>
                        <p className="text-xs text-slate-500">{new Date(o.createdAt).toLocaleDateString()} · {o.status}</p>
                      </div>
                      <div className="text-right text-xs">
                        <p className="text-slate-500">Gross ৳{Number(o.gross).toFixed(2)} · Commission ৳{Number(o.commission).toFixed(2)}</p>
                        <p className="text-base font-black text-[#14532D]">Net ৳{Number(o.net).toFixed(2)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Payout history */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-lg font-bold">Payout History ({(payoutData?.payouts || []).length})</h3>
                <button onClick={() => loadPayouts(token)} className="rounded-xl border px-3 py-1.5 text-xs font-semibold hover:bg-slate-50">Refresh</button>
              </div>
              {!(payoutData?.payouts || []).length ? (
                <p className="text-sm text-slate-500">No payouts recorded yet. When the admin pays you, it will appear here with the method and transaction reference.</p>
              ) : (
                <div className="space-y-2">
                  {(payoutData.payouts || []).map((p) => (
                    <div key={p._id} className="rounded-xl border border-slate-100 px-4 py-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-slate-800">৳{Number(p.netAmount).toFixed(2)} <span className="font-normal text-slate-500">net (gross ৳{Number(p.grossAmount).toFixed(2)} − commission ৳{Number(p.commissionAmount).toFixed(2)})</span></p>
                          <p className="text-xs text-slate-500">
                            {p.method} {p.transactionRef ? `· Ref: ${p.transactionRef}` : '· No transaction reference yet'} · {p.orders?.length || 0} order(s) · {new Date(p.requestedAt || p.createdAt).toLocaleDateString()}
                            {p.paidAt ? ` · Paid ${new Date(p.paidAt).toLocaleDateString()}` : ''}
                          </p>
                        </div>
                        <span className={`rounded-full px-3 py-0.5 text-xs font-black uppercase ${p.status === 'paid' ? 'bg-green-100 text-green-700' : p.status === 'failed' ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'}`}>
                          {p.status}
                        </span>
                      </div>
                      {p.notes && <p className="mt-1 text-xs text-slate-500">{p.notes}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── ADD / EDIT FORM ───────────────────────────────────────────────── */}
        {tab === 'add' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm mt-6">
            <h2 className="text-xl font-bold">{editingId ? 'Edit Product' : 'Add New Product'}</h2>
            {editingId && <p className="mt-1 text-xs text-amber-600">⚠ Editing will reset approval status — admin must re-approve.</p>}

            <form onSubmit={submitProduct} className="mt-4 grid gap-3 md:grid-cols-2">
              <Field label="Product Name" value={form.name} onChange={(v) => setF('name', v)} required />
              <Field label="Brand" value={form.brand} onChange={(v) => setF('brand', v)} placeholder="e.g. Samsung" />

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">Category</label>
                <select className="input" value={form.category} onChange={(e) => setF('category', e.target.value)} required>
                  <option value="">Select category</option>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              <Field 
                label="Base Price (৳)" 
                type="number" 
                min="0" 
                value={form.price} 
                onChange={(v) => setF('price', v)}
                required 
              />

              <div className="md:col-span-2">
                <label className="mb-1 block text-sm font-medium text-slate-700">Product Type</label>
                <select className="input" value={form.saleType} onChange={(e) => setF('saleType', e.target.value)}>
                  <option value="regular">Regular</option>
                  <option value="sale">On Sale</option>
                  <option value="preorder">Preorder</option>
                </select>
              </div>

              <Field label="Sale % Off" type="number" min="0" max="100" value={form.salePercent} onChange={(v) => setF('salePercent', v)} placeholder="e.g. 10" />
              <Field label="Discount Price (৳)" type="number" min="0" value={form.discountPrice} onChange={(v) => setF('discountPrice', v)} placeholder="Optional if % set" />
              <Field label="Sale Start" type="datetime-local" value={form.saleStartAt} onChange={(v) => setF('saleStartAt', v)} />
              <Field label="Sale End" type="datetime-local" value={form.saleEndAt} onChange={(v) => setF('saleEndAt', v)} />
              <Field label="Preorder Start" type="datetime-local" value={form.preorderStartAt} onChange={(v) => setF('preorderStartAt', v)} />
              <Field label="Preorder End" type="datetime-local" value={form.preorderEndAt} onChange={(v) => setF('preorderEndAt', v)} />

              <TextArea label="Description" value={form.description} onChange={(v) => setF('description', v)} className="md:col-span-2" />
              <TextArea label="Specifications" value={form.specifications} onChange={(v) => setF('specifications', v)} className="md:col-span-2" />

              <Field label="Colors (comma separated)" value={form.colors} onChange={(v) => setF('colors', v)} placeholder="Red, Blue" className="md:col-span-2" />
              <Field label="Sizes (comma separated)" value={form.sizes} onChange={(v) => setF('sizes', v)} placeholder="S, M, L, XL" className="md:col-span-2" />
              <Field label="Accessories (comma separated)" value={form.accessories} onChange={(v) => setF('accessories', v)} placeholder="Case, Charger" className="md:col-span-2" />
              <Field label="Stock / Quantity Available" type="number" min="0" value={form.stock} onChange={(v) => setF('stock', v)} placeholder="Enter 9999 for unlimited" />

              <div className="md:col-span-2">
                <label className="mb-1 block text-sm font-medium text-slate-700">Photos (up to 3)</label>
                <input className="input" type="file" accept="image/*" multiple onChange={(e) => setPhotos(Array.from(e.target.files || []).slice(0, 3))} />
                {editingId && <p className="mt-1 text-xs text-slate-400">Leave empty to keep existing photos.</p>}
                {photos.length > 0 && <p className="mt-1 text-xs text-slate-600">{photos.map((f) => f.name).join(', ')}</p>}
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-sm font-medium text-slate-700">Video (1 file, max 10 MB)</label>
                <input className="input" type="file" accept="video/*" onChange={(e) => setVideo((e.target.files || [])[0] || null)} />
              </div>

              <div className="md:col-span-2 flex gap-3">
                <button type="submit" disabled={submitting}
                  className="rounded-xl bg-mango-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-mango-600 disabled:opacity-60">
                  {submitting ? 'Saving...' : (editingId ? 'Save Changes' : 'Submit Product')}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* ── FLASH SALE ────────────────────────────────────────────────── */}
        {tab === 'flash' && (
          <div className="space-y-6 pt-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-mango-500 text-xl shadow-sm">⚡</div>
                <div>
                  <h2 className="text-xl font-bold">Apply for Flash Sale</h2>
                  <p className="text-xs text-slate-500">Submit your product for a time-limited flash deal. Admin will review & activate it.</p>
                </div>
              </div>

              {flashMsg && (
                <div className={`mb-4 rounded-xl px-4 py-3 text-sm ${
                  flashMsg.startsWith('✅') ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-mango-50 text-mango-700 border border-mango-100'
                }`}>
                  {flashMsg} <button className="ml-3 opacity-60 hover:opacity-100" onClick={() => setFlashMsg('')}>✕</button>
                </div>
              )}

              <form onSubmit={submitFlashApp} className="grid gap-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <label className="mb-1 block text-sm font-medium text-slate-700">Select Product *</label>
                  <select className="input" value={flashForm.productId} onChange={(e) => setFF('productId', e.target.value)} required>
                    <option value="">-- Choose an approved product --</option>
                    {products.filter(p => p.isApproved && p.saleType !== 'preorder').map(p => (
                      <option key={p._id} value={p._id}>
                        {p.name} — ৳{Number(p.price).toFixed(0)} ({p.category})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Discount % *</label>
                  <input className="input" type="number" min="1" max="90" placeholder="e.g. 30"
                    value={flashForm.requestedDiscount}
                    onChange={(e) => {
                      const disc = Number(e.target.value);
                      setFF('requestedDiscount', e.target.value);
                      const sel = products.find(p => p._id === flashForm.productId);
                      if (sel && disc > 0) setFF('requestedPrice', (sel.price * (1 - disc / 100)).toFixed(0));
                    }} required />
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Flash Sale Price (৳) *</label>
                  <input className="input" type="number" min="1" placeholder="Auto-fills from discount"
                    value={flashForm.requestedPrice}
                    onChange={(e) => setFF('requestedPrice', e.target.value)} required />
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Sale Starts *</label>
                  <input className="input" type="datetime-local" value={flashForm.proposedStartAt}
                    onChange={(e) => setFF('proposedStartAt', e.target.value)} required />
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Sale Ends *</label>
                  <input className="input" type="datetime-local" value={flashForm.proposedEndAt}
                    onChange={(e) => setFF('proposedEndAt', e.target.value)} required />
                </div>

                {/* Phase 4 — optional per-customer purchase limit. */}
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Per-customer limit (optional)</label>
                  <input className="input" type="number" min="1" placeholder="e.g. 2 — blank means no limit"
                    value={flashForm.perUserLimit || ''}
                    onChange={(e) => setFF('perUserLimit', e.target.value)} />
                  <p className="mt-1 text-[11px] text-slate-400">Max units one buyer can buy at the flash sale price.</p>
                </div>

                <div className="md:col-span-2">
                  <label className="mb-1 block text-sm font-medium text-slate-700">Note to Admin (optional)</label>
                  <textarea className="input min-h-[80px]" value={flashForm.sellerNote} onChange={(e) => setFF('sellerNote', e.target.value)} />
                </div>

                <div className="md:col-span-2">
                  <button type="submit" disabled={flashSubmitting}
                    className="rounded-xl bg-mango-500 px-6 py-2.5 text-sm font-bold text-white shadow hover:bg-mango-600 disabled:opacity-60">
                    {flashSubmitting ? 'Submitting...' : '⚡ Submit Flash Sale Application'}
                  </button>
                </div>
              </form>
            </div>

            {/* My applications */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-bold">My Applications ({flashApps.length})</h2>
                <button onClick={() => loadFlashApps(token)} className="rounded-xl border px-3 py-1.5 text-xs font-semibold hover:bg-slate-50">Refresh</button>
              </div>

              {flashApps.length === 0 ? (
                <div className="rounded-xl border-2 border-dashed border-slate-200 p-8 text-center">
                  <p className="text-3xl">⚡</p>
                  <p className="mt-2 text-sm text-slate-500">No applications yet. Submit your first flash sale request above!</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {flashApps.map((app) => {
                    const statusStyle = {
                      pending: 'bg-yellow-100 text-yellow-700 border-yellow-200',
                      approved: 'bg-green-100 text-green-700 border-green-200',
                      rejected: 'bg-red-100 text-red-700 border-red-200'
                    }[app.status] || 'bg-slate-100 text-slate-600 border-slate-200';
                    const statusIcon = { pending: '⏳', approved: '✅', rejected: '❌' }[app.status] || '?';
                    return (
                      <div key={app._id} className={`rounded-xl border p-4 ${statusStyle}`}>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-800">{app.product?.name || 'Product'}</p>
                            <p className="mt-0.5 text-xs text-slate-500">{app.product?.category}</p>
                          </div>
                          <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusStyle}`}>
                            {statusIcon} {app.status.charAt(0).toUpperCase() + app.status.slice(1)}
                          </span>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-700 sm:grid-cols-4">
                          <span><strong>Discount:</strong> {app.requestedDiscount}% off</span>
                          <span><strong>Flash Price:</strong> ৳{Number(app.requestedPrice).toFixed(0)}</span>
                          <span><strong>Start:</strong> {new Date(app.proposedStartAt).toLocaleDateString()}</span>
                          <span><strong>End:</strong> {new Date(app.proposedEndAt).toLocaleDateString()}</span>
                        </div>
                        {app.sellerNote && <p className="mt-2 text-xs text-slate-600"><strong>Your note:</strong> {app.sellerNote}</p>}
                        {app.adminNote && <p className="mt-1 text-xs"><strong>Admin note:</strong> {app.adminNote}</p>}
                        {app.status === 'pending' && (
                          <button onClick={() => withdrawFlashApp(app._id)}
                            className="mt-3 rounded-lg bg-white/70 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-white border border-slate-300">
                            Withdraw
                          </button>
                        )}
                        {app.status === 'approved' && (
                          <p className="mt-2 text-xs font-semibold text-green-700">🎉 Your product will appear on flash sale during the approved window!</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── KYC / Store Tab ── */}
        {tab === 'kyc' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm mt-6">
            <h2 className="mb-4 text-xl font-bold">Store Settings & Documents</h2>
            {kycMsg && <div className="mb-4 rounded bg-slate-100 p-3 text-sm font-semibold">{kycMsg}</div>}
            <form onSubmit={submitKyc} className="grid max-w-2xl gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-bold text-slate-600">Store Name</label>
                  <input className="input" value={kycForm.storeName} onChange={(e) => setKycForm(p => ({ ...p, storeName: e.target.value }))} required />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-bold text-slate-600">Your Full Name</label>
                  <input className="input" value={kycForm.realName} onChange={(e) => setKycForm(p => ({ ...p, realName: e.target.value }))} required />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-bold text-slate-600">Phone Number</label>
                  <input className="input" value={kycForm.phoneNumber} onChange={(e) => setKycForm(p => ({ ...p, phoneNumber: e.target.value }))} required />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-bold text-slate-600">Bank Details</label>
                  <input className="input" value={kycForm.bankDetails} onChange={(e) => setKycForm(p => ({ ...p, bankDetails: e.target.value }))} placeholder="Account No, Bank Name" required />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-bold text-slate-600">ID Type</label>
                  <select className="input" value={kycForm.idType} onChange={(e) => setKycForm(p => ({ ...p, idType: e.target.value }))} required>
                    <option value="national-id">National ID</option>
                    <option value="driving-license">Driving License</option>
                    <option value="passport">Passport</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-bold text-slate-600">ID Number</label>
                  <input className="input" value={kycForm.idNumber} onChange={(e) => setKycForm(p => ({ ...p, idNumber: e.target.value }))} required />
                </div>
              </div>

              <div className="mt-4 border-t pt-4">
                <h3 className="mb-3 font-semibold">Update Documents (Optional)</h3>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">ID Document</label>
                    <input type="file" accept="image/*" className="text-xs" onChange={(e) => setKycFiles(p => ({ ...p, idDocument: e.target.files[0] }))} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">Profile Photo</label>
                    <input type="file" accept="image/*" className="text-xs" onChange={(e) => setKycFiles(p => ({ ...p, photo: e.target.files[0] }))} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">Face Verification</label>
                    <input type="file" accept="image/*" className="text-xs" onChange={(e) => setKycFiles(p => ({ ...p, faceVerification: e.target.files[0] }))} />
                  </div>
                </div>
              </div>

              <button type="submit" disabled={kycSubmitting} className="mt-4 w-fit rounded-xl bg-brand-700 px-6 py-2.5 font-bold text-white transition hover:bg-brand-800 disabled:opacity-50">
                {kycSubmitting ? 'Saving...' : 'Save Store & KYC Info'}
              </button>
            </form>
          </div>
        )}

        {/* ── DELETE CONFIRM MODAL ─────────────────────────────────────────── */}
        {confirmDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
              <h3 className="text-lg font-bold text-slate-800">Delete Product?</h3>
              <p className="mt-2 text-sm text-slate-600">This cannot be undone. The listing will be permanently removed.</p>
              <div className="mt-5 flex gap-3">
                <button onClick={() => deleteProduct(confirmDelete)} className="flex-1 rounded-xl bg-red-600 py-2 text-sm font-semibold text-white hover:bg-red-700">Yes, Delete</button>
                <button onClick={() => setConfirmDelete(null)} className="flex-1 rounded-xl border border-slate-300 py-2 text-sm font-semibold hover:bg-slate-50">Cancel</button>
              </div>
            </div>
          </div>
        )}

      </main>
    </MarketplaceLayout>
  );
}

function StatCard({ label, value, color }) {
  return (
    <div className={`rounded-2xl p-4 text-white shadow-sm ${color}`}>
      <p className="text-xs font-semibold uppercase tracking-wide opacity-80">{label}</p>
      <p className="mt-2 text-2xl font-black">{value}</p>
    </div>
  );
}

function Field({ label, className = '', onChange, ...props }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <input className="input" {...props} onChange={(e) => onChange?.(e.target.value)} />
    </label>
  );
}

function TextArea({ label, className = '', onChange, ...props }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <textarea className="input min-h-[100px]" {...props} onChange={(e) => onChange?.(e.target.value)} />
    </label>
  );
}

const COURIERS = ['Pathao', 'Steadfast', 'RedX', 'eCourier', 'Sundarban', 'SA Paribahan', 'Janani', 'Other'];

function OrderRow({ order: o, token, apiBase, statusColor, onMsg, onStatusUpdate, onFraudUpdate }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(o.status || 'pending');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [tracking, setTracking] = useState({
    courierService: o.tracking?.courierService || '',
    trackingId: o.tracking?.trackingId || '',
    trackingUrl: o.tracking?.trackingUrl || ''
  });
  const [saving, setSaving] = useState(false);

  const handleStatusChange = async (nextStatus) => {
    setUpdatingStatus(true);
    try {
      await onStatusUpdate(o._id, nextStatus);
      setStatus(nextStatus);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const saveTracking = async () => {
    setSaving(true);
    try {
      const res = await fetch(`${apiBase}/orders/seller/${o._id}/tracking`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(tracking)
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.message || 'Failed');
      onMsg('✅ Tracking info saved successfully!');
    } catch (err) {
      onMsg(err.message || 'Failed to save tracking');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
      <button
        onClick={() => setOpen(!open)}
        className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 px-5 py-4 text-sm font-medium hover:bg-slate-50 transition"
      >
        <span className="text-left font-bold text-slate-800">
          {o.customer?.name || 'Customer'} · <span className="text-xs font-normal text-slate-400">{new Date(o.createdAt).toLocaleDateString()}</span>
        </span>
        <div className="flex items-center gap-3">
          <span className="font-black text-mango-600">৳{Number(o.myRevenue || 0).toFixed(0)}</span>
          <span className={`rounded-full px-3 py-0.5 text-xs font-black uppercase tracking-wider ${statusColor[o.status] || 'bg-slate-100 text-slate-600'}`}>
            {o.status}
          </span>
          <FraudBadge fraudCheck={o.fraudCheck} />
          <span className="text-slate-400 text-xs">{open ? '▲ Hide' : '▼ Manage'}</span>
        </div>
      </button>

      {open && (
        <div className="border-t border-slate-100 px-5 pb-5 pt-4 space-y-4 bg-slate-50/40">
          {/* Order info */}
          <div className="text-xs text-slate-700 space-y-1 bg-white p-4 rounded-xl border border-slate-100">
            <p><strong>Payment Method:</strong> {o.paymentMethod}</p>
            <p><strong>Delivery Address:</strong> {o.shippingAddress?.fullAddress || '—'}</p>
            <div className="mt-2 border-t border-slate-100 pt-2">
              <p className="font-bold text-slate-600 mb-1">Your Items in this Order:</p>
              <ul className="space-y-1">
                {(o.myItems || []).map((item, i) => (
                  <li key={i} className="flex justify-between text-xs text-slate-600">
                    <span>{item.name || 'Product'} × {item.quantity || 1}</span>
                    <span className="font-bold text-slate-800">৳{(Number(item.price || 0) * Number(item.quantity || 1)).toFixed(0)}</span>
                  </li>
                ))}
              </ul>
              {/* Earnings split — your items only, never the full order total */}
              <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                <p className="flex justify-between text-xs text-slate-600">
                  <span>Your gross</span>
                  <span className="font-bold text-slate-800">৳{Number(o.gross ?? o.myRevenue ?? 0).toFixed(2)}</span>
                </p>
                <p className="flex justify-between text-xs text-slate-600">
                  <span>Commission ({Number(o.commissionRate ?? 0)}%)</span>
                  <span className="font-bold text-slate-800">− ৳{Number(o.commission ?? 0).toFixed(2)}</span>
                </p>
                <p className="flex justify-between text-xs text-slate-600">
                  <span>Your net</span>
                  <span className="font-black text-[#14532D]">৳{Number(o.net ?? o.myRevenue ?? 0).toFixed(2)}</span>
                </p>
                <p className="text-[11px] text-slate-400">
                  {o.isPayoutEligible
                    ? 'Counts toward your pending payout balance (delivered + paid).'
                    : 'Not yet eligible for payout — an order counts once it is paid and delivered.'}
                </p>
              </div>
            </div>
          </div>

          {/* Fraud check (seller only — never shown to buyers) */}
          <FraudCheckDetail
            fraudCheck={o.fraudCheck}
            orderId={o._id}
            token={token}
            apiBase={apiBase}
            onUpdated={(fc) => onFraudUpdate?.(o._id, fc)}
          />

          {/* Status Progression Controls */}
          <div className="rounded-2xl bg-brand-50/80 border border-brand-200 p-4">
            <p className="text-xs font-black text-brand-700 mb-2">⚡ Order Status Workflow</p>
            
            {/* Quick Actions */}
            <div className="flex flex-wrap gap-2 mb-3">
              {o.status === 'pending' && (
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleStatusChange('confirmed')}
                  className="rounded-xl bg-brand-700 px-4 py-2 text-xs font-black text-white shadow-xs hover:bg-brand-800 disabled:opacity-50"
                >
                  ✅ Confirm Order
                </button>
              )}
              {o.status === 'confirmed' && (
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleStatusChange('processing')}
                  className="rounded-xl bg-purple-600 px-4 py-2 text-xs font-black text-white shadow-xs hover:bg-purple-700 disabled:opacity-50"
                >
                  📦 Mark as Processing / Packing
                </button>
              )}
              {o.status === 'processing' && (
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleStatusChange('shipped')}
                  className="rounded-xl bg-cyan-600 px-4 py-2 text-xs font-black text-white shadow-xs hover:bg-cyan-700 disabled:opacity-50"
                >
                  🚚 Mark as Shipped (Parcel Dispatched)
                </button>
              )}
              {o.status === 'shipped' && (
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleStatusChange('delivered')}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                >
                  🎉 Mark as Delivered
                </button>
              )}
              {['pending', 'confirmed'].includes(o.status) && (
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => {
                    if (confirm('Are you sure you want to cancel this order?')) handleStatusChange('cancelled');
                  }}
                  className="rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                >
                  ❌ Cancel
                </button>
              )}
            </div>

            {/* Custom status selector */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-brand-100">
              <span className="text-[11px] font-bold text-brand-700">Set Custom Status:</span>
              <select
                className="rounded-xl border border-brand-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 outline-none"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                {['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'].map((st) => (
                  <option key={st} value={st}>{st.toUpperCase()}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={updatingStatus || status === o.status}
                onClick={() => handleStatusChange(status)}
                className="rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-black text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {updatingStatus ? 'Updating...' : 'Update Status'}
              </button>
            </div>
          </div>

          {/* Tracking form */}
          <div className="rounded-2xl bg-mango-50/80 border border-mango-100 p-4">
            <p className="mb-2 text-xs font-black text-mango-700">🚚 Courier Tracking Waybill</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">Courier Service</label>
                <select className="w-full rounded-xl border border-mango-100 bg-white px-3 py-2 text-xs outline-none" value={tracking.courierService}
                  onChange={(e) => setTracking((t) => ({ ...t, courierService: e.target.value }))}>
                  <option value="">Select courier</option>
                  {COURIERS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">Parcel / Waybill ID</label>
                <input className="w-full rounded-xl border border-mango-100 bg-white px-3 py-2 text-xs font-mono outline-none" placeholder="e.g. PH-1234567"
                  value={tracking.trackingId}
                  onChange={(e) => setTracking((t) => ({ ...t, trackingId: e.target.value }))} />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-bold text-slate-600">Tracking URL (optional)</label>
                <input className="w-full rounded-xl border border-mango-100 bg-white px-3 py-2 text-xs outline-none" placeholder="https://steadfast.com.bd/track?id=..."
                  value={tracking.trackingUrl}
                  onChange={(e) => setTracking((t) => ({ ...t, trackingUrl: e.target.value }))} />
              </div>
            </div>
            <button onClick={saveTracking} disabled={saving || !tracking.trackingId}
              className="mt-3 rounded-xl bg-brand-700 px-4 py-2 text-xs font-bold text-white shadow-xs hover:opacity-90 disabled:opacity-50">
              {saving ? 'Saving...' : '💾 Save Tracking'}
            </button>
            {tracking.trackingId && (
              <p className="mt-2 text-xs text-green-600 font-semibold">✓ Tracking ID set — buyer can track this package in real time.</p>
            )}
          </div>

          {/* Actions & Invoice */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <a
              href={`/invoice/${o._id}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-1.5 text-xs font-bold text-brand-700 hover:bg-brand-100 transition"
            >
              <span>📄</span>
              <span>View / Print Customer Invoice</span>
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
