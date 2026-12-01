import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import MarketplaceLayout from '../components/MarketplaceLayout';
import { useStore } from '../components/StoreProvider';
import {
  BANGLADESH_AREAS,
  BANGLADESH_DIVISIONS,
  getDistrictOptions,
  getUpazilaOptions,
  getUnionOptions,
} from '../utils/bdAddressOptions';
import SEO from '../components/SEO';
import OrderCompleteButton from '../components/OrderCompleteButton';
import { getApiBase } from '../utils/apiBase';
import { DELIVERY, deliveryFeeFor, deliveryChargeFor } from '../utils/delivery';
import { getLang, t } from '../utils/i18n';

const API_BASE = getApiBase();

/* ─── Premium form input ───────────────────────────────────────────────────── */
function CInput({ type = 'text', placeholder, value, onChange, required, id, as: Tag = 'input', children, rows }) {
  const [focused, setFocused] = useState(false);
  const base = {
    display: 'block', width: '100%', boxSizing: 'border-box',
    padding: Tag === 'textarea' ? '12px 14px' : '0 14px',
    height: Tag === 'textarea' ? 'auto' : 48,
    border: `1.5px solid ${focused ? '#14532D' : 'rgba(148,163,184,0.35)'}`,
    borderRadius: 12,
    background: focused ? '#fff' : '#FFFBF2',
    fontSize: 14, color: '#1E293B', outline: 'none',
    boxShadow: focused ? '0 0 0 3px rgba(20,83,45,0.13)' : 'none',
    transition: 'all 200ms ease',
    fontFamily: 'inherit',
    resize: Tag === 'textarea' ? 'vertical' : undefined,
    minHeight: Tag === 'textarea' ? 80 : undefined,
  };
  if (Tag === 'textarea') {
    return (
      <textarea
        id={id} placeholder={placeholder} value={value} onChange={onChange}
        required={required} rows={rows || 3}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={base}
      />
    );
  }
  if (Tag === 'select') {
    return (
      <select
        id={id} value={value} onChange={onChange} required={required}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={{
          ...base,
          appearance: 'none',
          cursor: 'pointer',
          backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%2314532D' stroke-width='2'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' d='M19 9l-7 7-7-7'/%3E%3C/svg%3E")`,
          backgroundRepeat: 'no-repeat', backgroundPosition: 'right 12px center', backgroundSize: '16px',
          paddingRight: 40,
        }}
      >
        {children}
      </select>
    );
  }
  return (
    <input
      id={id} type={type} placeholder={placeholder} value={value}
      onChange={onChange} required={required}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={base}
    />
  );
}

/* ─── Field label ──────────────────────────────────────────────────────────── */
function FLabel({ htmlFor, children, required }) {
  return (
    <label htmlFor={htmlFor} style={{
      display: 'block', fontSize: 11.5, fontWeight: 700,
      color: '#14532D', marginBottom: 6, letterSpacing: '0.4px', textTransform: 'uppercase',
    }}>
      {children}{required && <span style={{ color: '#ef4444', marginLeft: 2 }}>*</span>}
    </label>
  );
}

/* ─── Section card wrapper ─────────────────────────────────────────────────── */
function SectionCard({ icon, title, children, accent = '#14532D' }) {
  return (
    <div style={{
      background: '#fff', borderRadius: 20, padding: '28px 28px 24px',
      boxShadow: '0 2px 16px rgba(20,83,45,0.07), 0 1px 4px rgba(0,0,0,0.04)',
      border: '1.5px solid rgba(20,83,45,0.10)',
      marginBottom: 20,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 22 }}>
        <div style={{
          width: 36, height: 36, borderRadius: 10, display: 'flex',
          alignItems: 'center', justifyContent: 'center', fontSize: 16,
          background: `linear-gradient(135deg, ${accent}18, ${accent}30)`,
        }}>
          {icon}
        </div>
        <h2 style={{ fontSize: 16, fontWeight: 800, color: '#1E293B', margin: 0, letterSpacing: '-0.2px' }}>{title}</h2>
      </div>
      {children}
    </div>
  );
}

/* ─── Payment method radio card ────────────────────────────────────────────── */
function PaymentCard({ value, selected, onChange, icon, label, sublabel }) {
  return (
    <label style={{
      display: 'flex', alignItems: 'center', gap: 14, padding: '14px 18px',
      borderRadius: 14, cursor: 'pointer',
      border: `2px solid ${selected ? '#14532D' : 'rgba(148,163,184,0.25)'}`,
      background: selected ? 'linear-gradient(135deg, rgba(20,83,45,0.06), rgba(20,83,45,0.02))' : '#FFFBF2',
      transition: 'all 200ms ease',
      boxShadow: selected ? '0 0 0 3px rgba(20,83,45,0.10)' : 'none',
    }}>
      <input
        type="radio" name="paymentMethod" value={value}
        checked={selected} onChange={() => onChange(value)}
        style={{ display: 'none' }}
      />
      <div style={{
        width: 20, height: 20, borderRadius: '50%', flexShrink: 0,
        border: `2px solid ${selected ? '#14532D' : '#cbd5e1'}`,
        background: selected ? '#14532D' : '#fff',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'all 200ms ease',
      }}>
        {selected && <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#fff' }} />}
      </div>
      <span style={{ fontSize: 18 }}>{icon}</span>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#1E293B' }}>{label}</div>
        {sublabel && <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{sublabel}</div>}
      </div>
    </label>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════ */
export default function Checkout() {
  const router = useRouter();
  const { cart, token, user, subtotal, couponDiscount, coupon, coupons, clearCouponCode } = useStore();
  const [lang, setLangState] = useState('en');
  useEffect(() => { setLangState(getLang()); }, []);
  const [message, setMessage] = useState('');
  const [msgIsError, setMsgIsError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [orderStatus, setOrderStatus] = useState('idle');
  const [step, setStep] = useState(1); // 1 = Address, 2 = Payment

  // Phase 4 — OpenBazar Coins redemption. 100 points = ৳1. Only for
  // logged-in buyers; the server re-checks the balance at order time.
  const [pointsBalance, setPointsBalance] = useState(null);
  const [pointsToUse, setPointsToUse] = useState('');
  useEffect(() => {
    if (!token) { setPointsBalance(null); return; }
    fetch(`${API_BASE}/points/balance`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((data) => setPointsBalance(Number(data?.balance || 0)))
      .catch(() => setPointsBalance(null));
  }, [token]);

  const [form, setForm] = useState({
    name: '', email: '', address: '',
    division: '', district: '', upazila: '', union: '', ward: '', area: '',
    locationType: '', phone: '',
    paymentMethod: 'COD',
    mobileBankingProvider: 'bKash',
    transactionId: '',
  });

  const districtOptions = useMemo(() => getDistrictOptions(form.division), [form.division]);
  const upazilaOptions = useMemo(() => getUpazilaOptions(form.district), [form.district]);
  const unionOptions = useMemo(() => getUnionOptions(form.upazila), [form.upazila]);
  const totalItems = useMemo(() => cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0), [cart]);

  const effectiveUser = user || null;

  useEffect(() => {
    if (!effectiveUser) return;
    setForm((prev) => ({
      ...prev,
      name: prev.name || effectiveUser.name || '',
      email: prev.email || effectiveUser.email || '',
      phone: prev.phone || effectiveUser.phone || '',
    }));
  }, [effectiveUser]);

  // Redirect to cart if empty
  useEffect(() => {
    if (!cart.length) router.push('/cart');
  }, [cart.length]);

  const choiceItems = useMemo(
    () => cart.reduce((sum, item) => sum + (item.isChoice ? Number(item.quantity || 0) : 0), 0),
    [cart]
  );
  const baseDeliveryCharge = useMemo(() => (
    totalItems > 0 ? deliveryFeeFor(String(form.division || '').trim().toLowerCase() === 'dhaka' ? 'dhaka' : 'outside') : 0
  ), [form.division, totalItems]);

  // Phase 4 — free delivery on 4+ items generally, or 3+ Choice items.
  const deliveryCharge = useMemo(
    () => deliveryChargeFor({ division: form.division, totalItems, choiceItems }),
    [form.division, totalItems, choiceItems]
  );
  const deliveryDiscountRate = baseDeliveryCharge > 0 ? 1 - deliveryCharge / baseDeliveryCharge : 0;

  // Phase 4 — Coins value: 100 points = ৳1, capped by the goods total
  // after vouchers and by the spendable balance. The server enforces
  // both caps again at order time.
  const pointsValue = useMemo(() => {
    const requested = Math.floor(Number(pointsToUse || 0));
    if (!requested || requested <= 0 || pointsBalance === null) return 0;
    const usable = Math.min(requested, pointsBalance, Math.floor(Math.max(0, subtotal - couponDiscount) * 100));
    return Number((usable / 100).toFixed(2));
  }, [pointsToUse, pointsBalance, subtotal, couponDiscount]);
  const pointsApplied = useMemo(() => {
    if (!pointsValue) return 0;
    return Math.min(Math.floor(Number(pointsToUse || 0)), pointsBalance ?? 0, Math.floor(Math.max(0, subtotal - couponDiscount) * 100));
  }, [pointsValue, pointsToUse, pointsBalance, subtotal, couponDiscount]);

  const total = useMemo(
    () => Math.max(0, subtotal - couponDiscount - pointsValue + deliveryCharge),
    [subtotal, couponDiscount, pointsValue, deliveryCharge]
  );

  const set = (field) => (e) => setForm((p) => ({ ...p, [field]: e.target.value }));

  const placeOrder = async (e) => {
    e.preventDefault();
    if (orderStatus !== 'idle') return;
    if (!cart.length) { setMessage(t('cartEmptyErr', lang)); return; }

    const cleanPhone = String(form.phone || '').replace(/\s+/g, '').trim();
    if (!cleanPhone) {
      setMessage(t('phoneRequired', lang));
      setMsgIsError(true);
      return;
    }
    const isValidPhone = /^01[3-9]\d{8}$/.test(cleanPhone) || /^(\+?8801|8801|01)[3-9]\d{8}$/.test(cleanPhone);
    if (!isValidPhone) {
      setMessage(t('invalidPhone', lang));
      setMsgIsError(true);
      return;
    }

    setLoading(true);
    setOrderStatus('processing');
    setMessage('');
    setMsgIsError(false);

    try {
      // Phase 4 — re-validate every applied voucher right before placing
      // the order (preview only; the server re-validates at order time).
      const appliedCodes = (coupons?.length ? coupons : (coupon ? [coupon] : [])).map((c) => c.code);
      if (appliedCodes.length) {
        const couponRes = await fetch(`${API_BASE}/coupons/validate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            codes: appliedCodes,
            subtotal,
            totalItems,
            items: cart.map((item) => ({ product: item._id, quantity: item.quantity }))
          }),
        });
        const couponData = await couponRes.json();
        if (!couponRes.ok) throw new Error(couponData.message || 'Coupon validation failed');
      }
      if (pointsApplied > 0 && !token) {
        throw new Error('Log in to redeem OpenBazar Coins');
      }

      const payload = {
        products: cart.map((item) => ({
          product: item._id, quantity: item.quantity,
          selectedWeight: item.selectedWeight || undefined,
          unitPrice: item.unitPrice || undefined,
        })),
        paymentMethod: form.paymentMethod === 'COD' ? 'COD' : form.mobileBankingProvider,
        paymentInfo: {
          transactionId: form.transactionId || undefined,
          customerName: form.name, email: form.email || undefined, phone: form.phone,
          division: form.division, district: form.district,
          upazila: form.upazila, union: form.union, ward: form.ward, area: form.area,
          fullAddress: [form.locationType, form.union, form.ward, form.area, form.address].filter(Boolean).join(', '),
          couponCode: coupon?.code || undefined,
          // Phase 4 — all applied voucher codes + Coins to redeem. The
          // server validates every code and the points balance at order
          // time; nothing here is trusted on its own.
          couponCodes: appliedCodes.length ? appliedCodes : undefined,
          pointsToRedeem: pointsApplied > 0 ? pointsApplied : undefined,
          payable: total,
        },
      };

      const res = await fetch(`${API_BASE}/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Order failed');

      const orderId = data.order?._id || data._id || '';
      const accessToken = data.accessToken || '';
      // Phase 2 token plumbing: the guest access token is the ONLY way a
      // guest can later open /track/:id and the invoice (backend returns
      // 401 without it). Store it under the per-order sessionStorage key
      // and pass it to order-success, which forwards it to Track/Invoice.
      // The token is never rendered in the UI.
      if (orderId && accessToken) {
        try { sessionStorage.setItem(`ob_order_token_${orderId}`, accessToken); } catch { /* ignore */ }
      }
      setOrderStatus('success');
      setMsgIsError(false);
      setMessage('Order placed successfully! 🎉');
      setTimeout(() => {
        const params = new URLSearchParams();
        if (orderId) params.set('orderId', orderId);
        if (accessToken) params.set('token', accessToken);
        const qs = params.toString();
        router.push(`/order-success${qs ? `?${qs}` : ''}`);
      }, 2000);
    } catch (error) {
      setOrderStatus('error');
      setMsgIsError(true);
      setMessage(error.message || t('orderFailed', lang));
      setTimeout(() => { setOrderStatus('idle'); setLoading(false); }, 1200);
      return;
    }
  };

  /* ── Guest checkout (Phase 2): NO login wall. Anyone can buy with
     name + phone + address; email is optional. Login is only needed for
     My Orders history — see the optional create-account offer on
     order-success. No phone-OTP gate here: the existing /verify-phone
     page is an account-security / Firebase-sandbox tool, not a guest
     checkout step, so no fake OTP verification was invented. ─────── */
  return (
    <MarketplaceLayout>
      <SEO title={t('checkout', lang)} description="Secure checkout on OpenBazar." canonical="/checkout" noindex />

      {/* Page background */}
      <div style={{
        minHeight: '100vh', paddingBottom: 60,
        background: 'radial-gradient(ellipse at 0% 0%, rgba(20,83,45,0.07) 0%, transparent 40%),' +
          'radial-gradient(ellipse at 100% 100%, rgba(234,88,12,0.06) 0%, transparent 40%), #FFFBF2',
      }}>

        {/* Header strip */}
        <div style={{
          background: 'linear-gradient(135deg, #EA580C 0%, #14532D 60%, #EA580C 100%)',
          padding: '18px 24px', marginBottom: 0,
        }}>
          <div style={{ maxWidth: 1100, margin: '0 auto', display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{
              width: 36, height: 36, borderRadius: 10, background: 'rgba(255,255,255,0.2)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
            }}>🛒</div>
            <div>
              <h1 style={{ margin: 0, fontSize: 18, fontWeight: 850, color: '#fff', letterSpacing: '-0.2px' }}>{t('secureCheckout', lang)}</h1>
              <p style={{ margin: 0, fontSize: 12, color: 'rgba(255,255,255,0.75)' }}>
                {user?.name ? <>Logged in as <strong>{user.name}</strong> · </> : null}{totalItems} item{totalItems !== 1 ? 's' : ''}
              </p>
            </div>

            {/* Step indicator */}
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
              {[1, 2].map((s) => (
                <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <div
                    onClick={() => s < step && setStep(s)}
                    style={{
                      width: 28, height: 28, borderRadius: '50%', display: 'flex',
                      alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800,
                      background: step >= s ? '#fff' : 'rgba(255,255,255,0.2)',
                      color: step >= s ? '#14532D' : 'rgba(255,255,255,0.6)',
                      cursor: s < step ? 'pointer' : 'default',
                      transition: 'all 200ms',
                    }}
                  >
                    {step > s ? '✓' : s}
                  </div>
                  <span style={{ fontSize: 11, fontWeight: 700, color: step >= s ? '#fff' : 'rgba(255,255,255,0.5)' }}>
                    {s === 1 ? t('stepAddress', lang) : t('stepPayment', lang)}
                  </span>
                  {s < 2 && <div style={{ width: 20, height: 2, background: 'rgba(255,255,255,0.3)', borderRadius: 2 }} />}
                </div>
              ))}
            </div>
          </div>
        </div>

        {!token && (
          <div style={{ maxWidth: 1100, margin: '0 auto', padding: '16px 16px 0' }}>
            <p style={{ margin: 0, padding: '10px 14px', borderRadius: 12, background: 'rgba(20,83,45,0.07)', border: '1px solid rgba(20,83,45,0.15)', fontSize: 13, fontWeight: 600, color: '#14532D' }}>
              {t('guestCheckoutNote', lang)}
            </p>
          </div>
        )}

        <div style={{ maxWidth: 1100, margin: '0 auto', padding: '28px 16px', display: 'grid', gridTemplateColumns: '1fr 340px', gap: 24, alignItems: 'start' }}
          className="checkout-grid"
        >
          {/* ── MAIN FORM ── */}
          <form onSubmit={placeOrder}>

            {/* ── STEP 1: Delivery Address ── */}
            <div style={{ display: step === 1 ? 'block' : 'none' }}>
              <SectionCard icon="👤" title={t('contactInfo', lang)}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <div>
                    <FLabel htmlFor="co-name" required>{t('fullName', lang)}</FLabel>
                    <CInput id="co-name" placeholder="Your full name" value={form.name} onChange={set('name')} required />
                  </div>
                  <div>
                    <FLabel htmlFor="co-phone" required>{t('phoneNumber', lang)}</FLabel>
                    <CInput id="co-phone" placeholder="01XXXXXXXXX" value={form.phone} onChange={set('phone')} required />
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <FLabel htmlFor="co-email">{t('emailOptional', lang)}</FLabel>
                    <CInput id="co-email" type="email" placeholder="your@email.com" value={form.email} onChange={set('email')} />
                  </div>
                </div>
              </SectionCard>

              <SectionCard icon="📍" title={t('deliveryAddress', lang)} accent="#10b981">
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>

                  {/* Division */}
                  <div>
                    <FLabel htmlFor="co-division" required>{t('division', lang)}</FLabel>
                    <CInput as="select" id="co-division" value={form.division}
                      onChange={(e) => setForm((p) => ({ ...p, division: e.target.value, district: '', upazila: '', union: '' }))}
                      required>
                      <option value="">{t('selectDivision', lang)}</option>
                      {BANGLADESH_DIVISIONS.map((d) => <option key={d} value={d}>{d}</option>)}
                    </CInput>
                  </div>

                  {/* District */}
                  <div>
                    <FLabel htmlFor="co-district" required>{t('district', lang)}</FLabel>
                    <CInput as="select" id="co-district" value={form.district}
                      onChange={(e) => setForm((p) => ({ ...p, district: e.target.value, upazila: '', union: '' }))}
                      required>
                      <option value="">{form.division ? t('selectDistrict', lang) : t('selectDivisionFirst', lang)}</option>
                      {districtOptions.map((d) => <option key={d} value={d}>{d}</option>)}
                    </CInput>
                  </div>

                  {/* Upazila */}
                  <div>
                    <FLabel htmlFor="co-upazila" required>{t('upazila', lang)}</FLabel>
                    {upazilaOptions.length > 0 ? (
                      <CInput as="select" id="co-upazila" value={form.upazila}
                        onChange={(e) => setForm((p) => ({ ...p, upazila: e.target.value, union: '' }))}
                        required>
                        <option value="">{form.district ? t('selectUpazila', lang) : t('selectDistrictFirst', lang)}</option>
                        {upazilaOptions.map((u) => <option key={u} value={u}>{u}</option>)}
                      </CInput>
                    ) : (
                      <CInput id="co-upazila" placeholder="Type your upazila / thana" value={form.upazila}
                        onChange={(e) => setForm((p) => ({ ...p, upazila: e.target.value, union: '' }))} required />
                    )}
                  </div>

                  {/* Union / Paurashava */}
                  <div>
                    <FLabel htmlFor="co-union">{t('union', lang)}</FLabel>
                    {unionOptions.length > 0 ? (
                      <CInput as="select" id="co-union" value={form.union}
                        onChange={(e) => setForm((p) => ({ ...p, union: e.target.value }))}>
                        <option value="">{t('selectUnion', lang)}</option>
                        {unionOptions.map((u) => <option key={u} value={u}>{u}</option>)}
                      </CInput>
                    ) : (
                      <CInput id="co-union" placeholder="Union / Paurashava (optional)"
                        value={form.union} onChange={set('union')} />
                    )}
                  </div>

                  {/* Area Type */}
                  <div>
                    <FLabel htmlFor="co-area-type">{t('areaType', lang)}</FLabel>
                    <CInput as="select" id="co-area-type" value={form.locationType}
                      onChange={set('locationType')}>
                      <option value="">{t('selectAreaType', lang)}</option>
                      {BANGLADESH_AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
                    </CInput>
                  </div>

                  {/* Ward */}
                  <div>
                    <FLabel htmlFor="co-ward">{t('wardNo', lang)}</FLabel>
                    <CInput id="co-ward" placeholder="Ward number (if applicable)" value={form.ward} onChange={set('ward')} />
                  </div>

                  {/* Area / Village / Road */}
                  <div style={{ gridColumn: '1 / -1' }}>
                    <FLabel htmlFor="co-area" required>{t('villageRoadArea', lang)}</FLabel>
                    <CInput id="co-area" placeholder="Village name, Road no., Area" value={form.area} onChange={set('area')} required />
                  </div>

                  {/* Full Address */}
                  <div style={{ gridColumn: '1 / -1' }}>
                    <FLabel htmlFor="co-address" required>{t('fullDeliveryAddress', lang)}</FLabel>
                    <CInput as="textarea" id="co-address" rows={3}
                      placeholder="House no., Floor, Building name, Landmark…"
                      value={form.address} onChange={set('address')} required />
                  </div>
                </div>

                {/* Delivery charge info banner */}
                {form.division && (
                  <div style={{
                    marginTop: 18, padding: '12px 16px', borderRadius: 12,
                    background: 'linear-gradient(135deg, rgba(16,185,129,0.08), rgba(16,185,129,0.04))',
                    border: '1px solid rgba(16,185,129,0.2)',
                    display: 'flex', alignItems: 'center', gap: 10,
                  }}>
                    <span style={{ fontSize: 20 }}>{String(form.division).toLowerCase() === 'dhaka' ? '🏙️' : '🚚'}</span>
                    <div>
                      <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#059669' }}>
                        {String(form.division).toLowerCase() === 'dhaka' ? `Dhaka delivery: ৳${DELIVERY.dhaka.fee} · ${DELIVERY.dhaka.slaLong}` : `${form.division} delivery: ৳${DELIVERY.outsideDhaka.fee} · ${DELIVERY.outsideDhaka.slaLong}`}
                      </p>
                      <p style={{ margin: 0, fontSize: 11.5, color: '#34d399' }}>
                        {totalItems >= DELIVERY.freeDeliveryMinItems || choiceItems >= DELIVERY.choiceFreeDeliveryMinItems
                          ? `🎉 FREE delivery!${choiceItems >= DELIVERY.choiceFreeDeliveryMinItems ? ` (${choiceItems} OpenBazar Choice items)` : ''}`
                          : totalItems >= 3 ? `✨ 3 items — ${DELIVERY.threeItemDiscountPercent}% delivery discount!` : 'Buy 3+ items to unlock delivery discounts · 3+ Choice items ship free'}
                      </p>
                    </div>
                  </div>
                )}
              </SectionCard>

              <button
                type="button"
                onClick={() => {
                  if (!form.name || !form.phone || !form.division || !form.district || !form.upazila || !form.area || !form.address) {
                    setMessage(t('fillRequiredFields', lang));
                    setMsgIsError(true);
                    return;
                  }
                  const cleanPhone = String(form.phone || '').replace(/\s+/g, '').trim();
                  const isValidPhone = /^01[3-9]\d{8}$/.test(cleanPhone) || /^(\+?8801|8801|01)[3-9]\d{8}$/.test(cleanPhone);
                  if (!isValidPhone) {
                    setMessage(t('invalidPhone', lang));
                    setMsgIsError(true);
                    return;
                  }
                  setMessage('');
                  setStep(2);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                style={{
                  width: '100%', height: 52, borderRadius: 14, border: 'none',
                  background: 'linear-gradient(135deg,#EA580C,#14532D)',
                  color: '#fff', fontSize: 15, fontWeight: 800, cursor: 'pointer',
                  boxShadow: '0 4px 18px rgba(20,83,45,0.35)',
                  transition: 'all 200ms', letterSpacing: '0.3px',
                }}
              >
                {t('continueToPayment', lang)} →
              </button>
            </div>

            {/* ── STEP 2: Payment ── */}
            <div style={{ display: step === 2 ? 'block' : 'none' }}>

              {/* Back button */}
              <button type="button" onClick={() => setStep(1)} style={{
                background: 'none', border: 'none', color: '#14532D', fontSize: 13,
                fontWeight: 700, cursor: 'pointer', marginBottom: 16, padding: 0,
                display: 'flex', alignItems: 'center', gap: 6,
              }}>
                ← {t('backToAddress', lang)}
              </button>

              {/* Address summary */}
              <div style={{
                background: 'linear-gradient(135deg,rgba(20,83,45,0.06),rgba(234,88,12,0.04))',
                border: '1.5px solid rgba(20,83,45,0.14)', borderRadius: 16, padding: '16px 20px', marginBottom: 20,
                display: 'flex', gap: 14, alignItems: 'flex-start',
              }}>
                <span style={{ fontSize: 22 }}>📍</span>
                <div>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#1E293B' }}>{form.name} · {form.phone}</p>
                  <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#475569', lineHeight: 1.6 }}>
                    {[form.area, form.upazila, form.district, form.division].filter(Boolean).join(', ')}
                    {form.address && ` — ${form.address}`}
                  </p>
                </div>
                <button type="button" onClick={() => setStep(1)} style={{
                  marginLeft: 'auto', background: 'none', border: '1px solid rgba(20,83,45,0.25)',
                  color: '#14532D', fontSize: 11, fontWeight: 700, cursor: 'pointer',
                  padding: '4px 12px', borderRadius: 8, whiteSpace: 'nowrap',
                }}>
                  Edit
                </button>
              </div>

              <SectionCard icon="💳" title={t('paymentMethod', lang)} accent="#EA580C">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <PaymentCard value="COD" selected={form.paymentMethod === 'COD'} onChange={(v) => setForm((p) => ({ ...p, paymentMethod: v }))}
                    icon="💵" label={`${t('cashOnDelivery', lang)} (COD)`} sublabel={t('codDesc', lang)} />
                  <PaymentCard value="bKash" selected={form.paymentMethod === 'bKash'} onChange={(v) => setForm((p) => ({ ...p, paymentMethod: v, mobileBankingProvider: 'bKash' }))}
                    icon="🔴" label="bKash" sublabel="Send money via bKash mobile banking" />
                  <PaymentCard value="Nagad" selected={form.paymentMethod === 'Nagad'} onChange={(v) => setForm((p) => ({ ...p, paymentMethod: v, mobileBankingProvider: 'Nagad' }))}
                    icon="🟠" label="Nagad" sublabel="Send money via Nagad mobile banking" />
                  <PaymentCard value="Rocket" selected={form.paymentMethod === 'Rocket'} onChange={(v) => setForm((p) => ({ ...p, paymentMethod: v, mobileBankingProvider: 'Rocket' }))}
                    icon="🟣" label="Rocket" sublabel="Send money via Rocket mobile banking" />
                </div>
              </SectionCard>

              {/* Mobile banking details */}
              {form.paymentMethod !== 'COD' && (
                <SectionCard icon="📲" title={t('mobileBanking', lang)} accent="#EA580C">
                  <div style={{
                    padding: '16px 18px', borderRadius: 14,
                    background: 'linear-gradient(135deg, rgba(234,88,12,0.08), rgba(234,88,12,0.04))',
                    border: '1px solid rgba(234,88,12,0.25)', marginBottom: 18,
                  }}>
                    <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: '#9A3412' }}>
                      Send ৳{total.toFixed(2)} via {form.mobileBankingProvider}
                    </p>
                    <ul style={{ margin: '10px 0 0', paddingLeft: 20, color: '#9A3412', fontSize: 13, lineHeight: 1.8 }}>
                      <li>bKash: 01XXXXXXXXX (Send Money)</li>
                      <li>Nagad: 01XXXXXXXXX (Send Money)</li>
                      <li>Rocket: 01XXXXXXXXX (Send Money)</li>
                    </ul>
                    <p style={{ margin: '8px 0 0', fontSize: 12, color: '#9A3412' }}>
                      After sending, enter your Transaction ID below. Your order will be placed as awaiting verification until our team confirms your payment.
                    </p>
                  </div>

                  <div>
                    <FLabel htmlFor="co-txid" required>{t('transactionId', lang)}</FLabel>
                    <CInput id="co-txid" placeholder={`Enter your ${form.mobileBankingProvider} Transaction ID`}
                      value={form.transactionId} onChange={set('transactionId')} required />
                  </div>
                </SectionCard>
              )}

              {/* Message */}
              {message && (
                <div style={{
                  padding: '12px 16px', borderRadius: 12, marginBottom: 16, fontSize: 13.5, fontWeight: 600,
                  background: msgIsError ? 'rgba(239,68,68,0.08)' : 'rgba(34,197,94,0.09)',
                  color: msgIsError ? '#dc2626' : '#15803d',
                  border: msgIsError ? '1px solid rgba(239,68,68,0.2)' : '1px solid rgba(34,197,94,0.2)',
                  animation: 'label-fade-in 0.3s ease forwards',
                }}>
                  {message}
                </div>
              )}

              <OrderCompleteButton status={orderStatus} disabled={loading && orderStatus === 'idle'} />
            </div>

            {/* Step 1 message */}
            {step === 1 && message && (
              <div style={{
                marginTop: 16, padding: '12px 16px', borderRadius: 12, fontSize: 13.5, fontWeight: 600,
                background: msgIsError ? 'rgba(239,68,68,0.08)' : 'rgba(34,197,94,0.09)',
                color: msgIsError ? '#dc2626' : '#15803d',
                border: msgIsError ? '1px solid rgba(239,68,68,0.2)' : '1px solid rgba(34,197,94,0.2)',
              }}>
                {message}
              </div>
            )}
          </form>

          {/* ── ORDER SUMMARY SIDEBAR ── */}
          <aside className="checkout-sidebar" style={{
            position: 'sticky', top: 24,
            background: '#fff', borderRadius: 20, overflow: 'hidden',
            boxShadow: '0 2px 16px rgba(20,83,45,0.09), 0 1px 4px rgba(0,0,0,0.04)',
            border: '1.5px solid rgba(20,83,45,0.10)',
          }}>
            {/* Sidebar header */}
            <div style={{
              background: 'linear-gradient(135deg,#14532D,#EA580C)',
              padding: '18px 24px',
            }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#fff' }}>{t('orderSummary', lang)}</h2>
              <p style={{ margin: '4px 0 0', fontSize: 12, color: 'rgba(255,255,255,0.75)' }}>
                {totalItems} item{totalItems !== 1 ? 's' : ''} in your cart
              </p>
            </div>

            <div style={{ padding: '20px 24px' }}>
              {/* Cart items */}
              <div style={{ marginBottom: 16, maxHeight: 200, overflowY: 'auto' }}>
                {cart.map((item) => (
                  <div key={item.cartKey || item._id} style={{
                    display: 'flex', alignItems: 'center', gap: 10, paddingBottom: 12,
                    borderBottom: '1px solid rgba(148,163,184,0.15)', marginBottom: 10,
                  }}>
                    <div style={{
                      width: 40, height: 40, borderRadius: 10, overflow: 'hidden',
                      background: '#f1f5f9', flexShrink: 0,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
                    }}>
                      {item.images?.[0] ? (
                        <img src={item.images[0]} alt={item.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : '📦'}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ margin: 0, fontSize: 12.5, fontWeight: 600, color: '#1E293B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</p>
                      <p style={{ margin: 0, fontSize: 11.5, color: '#64748b' }}>Qty: {item.quantity}{item.selectedWeight ? ` · ${item.selectedWeight}` : ''}</p>
                    </div>
                    <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#1E293B', whiteSpace: 'nowrap' }}>
                      ৳{((item.unitPrice || 0) * item.quantity).toFixed(0)}
                    </p>
                  </div>
                ))}
              </div>

              {/* Delivery tip */}
              {totalItems > 0 && (
                <div style={{
                  padding: '10px 14px', borderRadius: 10, marginBottom: 16,
                  background: deliveryDiscountRate > 0 ? 'rgba(16,185,129,0.08)' : 'rgba(20,83,45,0.06)',
                  border: `1px solid ${deliveryDiscountRate > 0 ? 'rgba(16,185,129,0.2)' : 'rgba(20,83,45,0.12)'}`,
                }}>
                  <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: deliveryDiscountRate > 0 ? '#059669' : '#14532D' }}>
                    {totalItems >= DELIVERY.freeDeliveryMinItems || choiceItems >= DELIVERY.choiceFreeDeliveryMinItems ? `🎉 FREE delivery!${choiceItems >= DELIVERY.choiceFreeDeliveryMinItems ? ` (${choiceItems} Choice items)` : ''}` : totalItems >= 3 ? `✨ 3 items — ${DELIVERY.threeItemDiscountPercent}% delivery off` : `🚀 Add ${3 - totalItems} more item${3 - totalItems !== 1 ? 's' : ''} for delivery discount · 3+ Choice items ship free`}
                  </p>
                </div>
              )}

              {/* Price breakdown */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13.5 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                  <span>{t('subtotal', lang)}</span><span style={{ fontWeight: 600 }}>৳{subtotal.toFixed(2)}</span>
                </div>
                {totalItems > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                    <span>{t('baseDelivery', lang)}</span><span>৳{baseDeliveryCharge.toFixed(2)}</span>
                  </div>
                )}
                {totalItems > 0 && deliveryDiscountRate > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669' }}>
                    <span>{t('deliveryDiscount', lang)}</span><span>−৳{(baseDeliveryCharge - deliveryCharge).toFixed(2)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                  <span>{t('delivery', lang)}</span>
                  <span style={{ fontWeight: 600, color: deliveryCharge === 0 ? '#059669' : undefined }}>
                    {deliveryCharge === 0 ? 'FREE 🎉' : `৳${deliveryCharge.toFixed(2)}`}
                  </span>
                </div>
                {couponDiscount > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669' }}>
                    <span>Vouchers ({(coupons?.length ? coupons : (coupon ? [coupon] : [])).map((c) => c.code).join(' + ')})</span><span>−৳{couponDiscount.toFixed(2)}</span>
                  </div>
                )}
                {pointsValue > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669' }}>
                    <span>OpenBazar Coins ({pointsApplied} pts)</span><span>−৳{pointsValue.toFixed(2)}</span>
                  </div>
                )}

                {/* Total */}
                <div style={{
                  marginTop: 8, paddingTop: 14,
                  borderTop: '2px solid rgba(20,83,45,0.12)',
                  background: 'linear-gradient(135deg,rgba(20,83,45,0.06),rgba(234,88,12,0.04))',
                  borderRadius: 12, padding: '14px 16px',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                }}>
                  <span style={{ fontSize: 15, fontWeight: 700, color: '#1E293B' }}>{t('totalPayable', lang)}</span>
                  <span style={{ fontSize: 22, fontWeight: 900, color: '#14532D' }}>৳{total.toFixed(2)}</span>
                </div>
              </div>

              {/* Phase 4 — OpenBazar Coins redemption. 100 points = ৳1.
                  Logged-in buyers only; guests see the login note. */}
              {token && pointsBalance !== null && (
                <div style={{ marginTop: 18, padding: '14px', borderRadius: 12, background: '#FFFBF2', border: '1px solid rgba(20,83,45,0.12)' }}>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 800, color: '#14532D' }}>
                    🪙 OpenBazar Coins: {pointsBalance.toLocaleString()} available
                  </p>
                  <p style={{ margin: '4px 0 10px', fontSize: 11.5, color: '#64748b', lineHeight: 1.6 }}>
                    100 points = ৳1 · Points are never cash and expire after 12 months.
                    You earn 1 point per ৳1 spent once an order is delivered and paid.
                  </p>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      type="number" min="0" step="1"
                      value={pointsToUse}
                      onChange={(e) => setPointsToUse(e.target.value.replace(/[^0-9]/g, ''))}
                      placeholder="Points to use"
                      style={{
                        flex: 1, minWidth: 0, height: 40, borderRadius: 10, padding: '0 12px',
                        border: '1.5px solid rgba(148,163,184,0.35)', background: '#fff',
                        fontSize: 13, color: '#1E293B', outline: 'none',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setPointsToUse(String(Math.min(pointsBalance, Math.floor(Math.max(0, subtotal - couponDiscount) * 100))))}
                      style={{
                        borderRadius: 10, border: '1.5px solid #14532D', background: '#fff',
                        color: '#14532D', padding: '0 12px', fontSize: 12, fontWeight: 800, cursor: 'pointer',
                      }}
                    >
                      Use max
                    </button>
                  </div>
                  {pointsValue > 0 && (
                    <p style={{ margin: '8px 0 0', fontSize: 12, fontWeight: 700, color: '#059669' }}>
                      Redeeming {pointsApplied.toLocaleString()} points = ৳{pointsValue.toFixed(2)} off
                    </p>
                  )}
                </div>
              )}
              {!token && (
                <p style={{ marginTop: 18, fontSize: 11.5, color: '#64748b', textAlign: 'center', lineHeight: 1.6 }}>
                  <Link href="/login" style={{ color: '#14532D', fontWeight: 700 }}>Log in</Link> to redeem OpenBazar Coins (100 points = ৳1) and use collected vouchers.
                </p>
              )}

              <div style={{ marginTop: 18, padding: '12px 14px', borderRadius: 10, background: '#FFFBF2', border: '1px solid rgba(20,83,45,0.10)' }}>
                <p style={{ margin: 0, fontSize: 11.5, color: '#64748b', textAlign: 'center', lineHeight: 1.6 }}>
                  🔒 Secure & encrypted · ✅ Order confirmation via email
                </p>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Responsive styles */}
      <style>{`
        @media (max-width: 768px) {
          .checkout-grid {
            grid-template-columns: 1fr !important;
          }
          .checkout-sidebar {
            position: static !important;
            order: -1;
          }
        }
        @media (max-width: 480px) {
          .checkout-grid {
            padding: 16px 12px !important;
          }
        }
      `}</style>
    </MarketplaceLayout>
  );
}
