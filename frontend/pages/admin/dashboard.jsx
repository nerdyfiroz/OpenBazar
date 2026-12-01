import { useEffect, useState } from 'react';
import MarketplaceLayout from '../../components/MarketplaceLayout';
import SEO from '../../components/SEO';
import Link from 'next/link';
import { FraudBadge, FraudCheckDetail } from '../../components/FraudBadge';
import { resolveImageSrc } from '../../utils/resolveImageSrc';
import VerifiedBadge from '../../components/VerifiedBadge';
import { useStore } from '../../components/StoreProvider';
import { getApiBase } from '../../utils/apiBase';

const API_BASE = getApiBase();
const API_ORIGIN = API_BASE.replace(/\/api\/?$/, '');

export default function AdminDashboard() {
  const store = useStore();
  const [dashboard, setDashboard] = useState(null);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [returns, setReturns] = useState([]);
  const [payouts, setPayouts] = useState([]);
  const [payoutBalances, setPayoutBalances] = useState([]);
  const [commissionRate, setCommissionRate] = useState(0);
  const [payoutForm, setPayoutForm] = useState({ sellerId: '', orderIds: [], method: 'bKash', transactionRef: '', notes: '' });
  const [paidRef, setPaidRef] = useState({});
  const [users, setUsers] = useState([]);
  const [sellerApplications, setSellerApplications] = useState([]);
  const [badgeRequests, setBadgeRequests] = useState([]);
  const [verificationFee, setVerificationFee] = useState(0);
  const [flashSale, setFlashSale] = useState(null);
  const [flashSaleTimer, setFlashSaleTimer] = useState('');
  const [flashSaleApps, setFlashSaleApps] = useState([]);
  const [flashAppFilter, setFlashAppFilter] = useState('pending');
  const [coupons, setCoupons] = useState([]);
  const [adminForm, setAdminForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: ''
  });
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [editingCouponId, setEditingCouponId] = useState(null);
  const [couponForm, setCouponForm] = useState({
    code: '',
    type: 'percentage',
    value: '',
    minOrderAmount: 0,
    maxDiscount: '',
    usageLimit: '',
    minItemCount: '',
    perUserLimit: '',
    maxUsers: '',
    startsAt: '',
    expiresAt: '',
    isActive: true,
    isFeatured: false,
    collectible: false,
    featuredTitle: 'VIP Promo Code',
    featuredSubtitle: 'Use promo code below at checkout to unlock instant discounts.'
  });
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);

  const token = store?.token || (typeof window !== 'undefined'
    ? (localStorage.getItem('ob_token') || localStorage.getItem('token'))
    : null);

  useEffect(() => {
    // Fast path: if the store already knows the role.
    const role = store?.user?.role;
    if (role) {
      setIsAdmin(role === 'admin');
    }
  }, [store?.user?.role]);

  const normalizeList = (payload, key) => {
    if (Array.isArray(payload)) return payload;
    if (payload && Array.isArray(payload[key])) return payload[key];
    return [];
  };

  const toDateTimeLocal = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };

  const resetCouponForm = () => {
    setEditingCouponId(null);
    setCouponForm({
      code: '',
      type: 'percentage',
      value: '',
      minOrderAmount: 0,
      maxDiscount: '',
      usageLimit: '',
      minItemCount: '',
      perUserLimit: '',
      maxUsers: '',
      startsAt: '',
      expiresAt: '',
      isActive: true,
      isFeatured: false,
      collectible: false,
      featuredTitle: 'VIP Promo Code',
      featuredSubtitle: 'Use promo code below at checkout to unlock instant discounts.'
    });
  };

  const fetchData = async () => {
    if (!token) {
      setLoading(false);
      setMessage('Admin token not found. Please login as admin.');
      return;
    }

    // Guard: prevent confusing “failed sections” when user is not an admin.
    if (store?.user && store.user.role && store.user.role !== 'admin') {
      setLoading(false);
      setMessage('This account is not an admin. Please login with an admin account to access the admin dashboard.');
      return;
    }

    setLoading(true);
    setMessage('');

    try {
      const fetchJson = async (url, options = {}) => {
        try {
          const res = await fetch(url, options);
          const contentType = res.headers.get('content-type') || '';
          const data = contentType.includes('application/json') ? await res.json() : null;

          if (!res.ok) {
            return {
              ok: false,
              status: res.status,
              data: null,
              message: (data && (data.message || data.error)) || `Request failed (${res.status})`
            };
          }

          return { ok: true, status: res.status, data };
        } catch {
          return { ok: false, status: 0, data: null, message: 'Network error' };
        }
      };

      const [dashRes, productRes, orderRes, userRes, sellerAppRes, badgeReqRes, feeRes, flashSaleRes, couponRes, flashAppsRes, returnsRes, payoutsRes] = await Promise.all([
        fetchJson(`${API_BASE}/dashboard/admin`, { headers: { Authorization: `Bearer ${token}` } }),
        fetchJson(`${API_BASE}/products/admin/all`, { headers: { Authorization: `Bearer ${token}` } }),
        fetchJson(`${API_BASE}/orders/admin/all`, { headers: { Authorization: `Bearer ${token}` } }),
        fetchJson(`${API_BASE}/auth/users`, { headers: { Authorization: `Bearer ${token}` } }),
        fetchJson(`${API_BASE}/auth/admin/seller-applications`, { headers: { Authorization: `Bearer ${token}` } }),
        fetchJson(`${API_BASE}/auth/admin/seller-verification-requests`, { headers: { Authorization: `Bearer ${token}` } }),
        fetchJson(`${API_BASE}/auth/admin/seller-verification-fee`, { headers: { Authorization: `Bearer ${token}` } }),
        fetchJson(`${API_BASE}/dashboard/flash-sale`),
        fetchJson(`${API_BASE}/coupons/admin/all`, { headers: { Authorization: `Bearer ${token}` } }),
        fetchJson(`${API_BASE}/flash-sale/admin/all`, { headers: { Authorization: `Bearer ${token}` } }),
        fetchJson(`${API_BASE}/returns/admin/all`, { headers: { Authorization: `Bearer ${token}` } }),
        fetchJson(`${API_BASE}/payouts/admin/all`, { headers: { Authorization: `Bearer ${token}` } })
      ]);

      const failedSections = [];

      if (!dashRes.ok) failedSections.push('dashboard overview');
      if (!productRes.ok) failedSections.push('products');
      if (!orderRes.ok) failedSections.push('orders');
      if (!userRes.ok) failedSections.push('users');
      if (!sellerAppRes.ok) failedSections.push('seller applications');
      if (!badgeReqRes.ok) failedSections.push('badge requests');
      if (!feeRes.ok) failedSections.push('verification fee');
      if (!flashSaleRes.ok) failedSections.push('flash sale');
      if (!couponRes.ok) failedSections.push('coupons');
      if (!returnsRes.ok) failedSections.push('returns');
      if (!payoutsRes.ok) failedSections.push('payouts');

      const anyAuthError = [dashRes, productRes, orderRes, userRes, sellerAppRes, badgeReqRes, feeRes, couponRes, flashAppsRes, payoutsRes]
        .some((r) => r && !r.ok && (r.status === 401 || r.status === 403));

      setDashboard(dashRes.data || {
        totalOrders: 0,
        totalSellers: 0,
        totalProducts: 0,
        totalSales: 0,
        totalProductsSold: 0,
        totalVisitors: 0,
        totalCommission: 0,
        topSellingProducts: []
      });
      setProducts(normalizeList(productRes.data, 'products'));
      setOrders(normalizeList(orderRes.data, 'orders'));
      setUsers(normalizeList(userRes.data, 'users'));
      setSellerApplications(normalizeList(sellerAppRes.data, 'users'));
      setBadgeRequests(normalizeList(badgeReqRes.data, 'users'));
      setVerificationFee(Number(feeRes.data?.fee || 0));
      setFlashSale(flashSaleRes.data || { status: 'inactive', count: 0, nextEndsAt: null });
      if (flashSaleRes.data?.nextEndsAt) {
        setFlashSaleTimer(toDateTimeLocal(flashSaleRes.data.nextEndsAt));
      }
      setCoupons(Array.isArray(couponRes.data) ? couponRes.data : []);
      setFlashSaleApps(Array.isArray(flashAppsRes.data?.applications) ? flashAppsRes.data.applications : []);
      setReturns(normalizeList(returnsRes.data, 'returns'));
      setPayouts(Array.isArray(payoutsRes.data?.payouts) ? payoutsRes.data.payouts : []);
      setPayoutBalances(Array.isArray(payoutsRes.data?.pendingBalances) ? payoutsRes.data.pendingBalances : []);
      if (payoutsRes.data?.commissionRate !== undefined) setCommissionRate(Number(payoutsRes.data.commissionRate || 0));

      if (anyAuthError) {
        setMessage('You are not authorized to view admin data. Please login with an admin account.');
      } else if (failedSections.length) {
        setMessage(`Some sections failed to load: ${failedSections.join(', ')}.`);
      }
    } catch (err) {
      setMessage(err.message || 'Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) {
      setLoading(false);
      setMessage('Admin token not found. Please login as admin.');
      return;
    }

    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, store?.user?.role]);

  const updateProduct = async (productId, updates) => {
    if (!token) return;

    try {
      const res = await fetch(`${API_BASE}/products/admin/${productId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(updates)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Product update failed');
      }

      setProducts((prev) => (Array.isArray(prev) ? prev.map((p) => (p._id === productId ? data.product : p)) : []));
      setMessage('Product updated successfully');
      fetchData();
    } catch (err) {
      setMessage(err.message || 'Product update failed');
    }
  };

  const [modifiedProductIds, setModifiedProductIds] = useState(new Set());
  const [savingAllProducts, setSavingAllProducts] = useState(false);

  const onProductFieldChange = (productId, field, value) => {
    setProducts((prev) => (Array.isArray(prev) ? prev.map((p) => {
      if (p._id === productId) {
        const updated = { ...p, [field]: value };
        if (field === 'isOutOfStock') {
          updated.stock = value ? 0 : (p.stock === 0 ? 9999 : (p.stock || 9999));
        }
        return updated;
      }
      return p;
    }) : []));
    setModifiedProductIds((prev) => new Set(prev).add(productId));
  };

  const saveAllProducts = async () => {
    if (!token || !products.length) return;
    setSavingAllProducts(true);
    setMessage('');
    try {
      const targets = modifiedProductIds.size > 0
        ? products.filter((p) => modifiedProductIds.has(p._id))
        : products;

      const updatesPayload = targets.map((p) => ({
        _id: p._id,
        price: Number(p.price) || 0,
        saleType: p.saleType || 'regular',
        salePercent: Number(p.salePercent) || 0,
        discountPrice: p.discountPrice !== null && p.discountPrice !== undefined ? Number(p.discountPrice) : null,
        saleStartAt: p.saleStartAt || null,
        saleEndAt: p.saleEndAt || null,
        isApproved: Boolean(p.isApproved),
        isActive: Boolean(p.isActive),
        isOutOfStock: Boolean(p.isOutOfStock || (p.stock !== undefined && p.stock <= 0)),
        stock: p.isOutOfStock ? 0 : (p.stock ?? 9999),
        isChoice: Boolean(p.isChoice),
        choiceFastDelivery: Boolean(p.choiceFastDelivery),
        flashSalePerUserLimit: p.flashSalePerUserLimit ?? null,
      }));

      const res = await fetch(`${API_BASE}/products/admin/bulk-update`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ updates: updatesPayload })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Bulk update failed');

      setMessage(`✅ All product changes saved! (${data.products?.length || targets.length} products updated)`);
      setModifiedProductIds(new Set());
      fetchData();
    } catch (err) {
      setMessage(err.message || 'Failed to save product changes');
    } finally {
      setSavingAllProducts(false);
    }
  };

  const adminReturnAction = async (returnId, action, body = {}) => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/returns/${returnId}/${action}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Action failed');
      setReturns((prev) => prev.map((r) => (r._id === returnId ? data.return : r)));
      setMessage(data.message || `Return ${action}d`);
    } catch (err) {
      setMessage(err.message || 'Failed to update return');
    }
  };

  const updateOrderStatus = async (orderId, status) => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/orders/admin/${orderId}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status, note: statusNote })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Update failed');
      setOrders((prev) => (Array.isArray(prev) ? prev.map((o) => (o._id === orderId ? data.order : o)) : []));
      setMessage('Order updated');
    } catch (err) {
      setMessage(err.message || 'Order update failed');
    }
  };

  const deleteProduct = async (productId) => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/products/admin/${productId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Product delete failed');
      setProducts((prev) => prev.filter((p) => p._id !== productId));
      setMessage('Seller post deleted successfully');
    } catch (err) {
      setMessage(err.message || 'Product delete failed');
    }
  };

  const reviewSellerApplication = async (userId, status) => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/auth/admin/seller-applications/${userId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to review seller application');
      setMessage(data.message || 'Seller application reviewed');
      fetchData();
    } catch (err) {
      setMessage(err.message || 'Failed to review seller application');
    }
  };

  const updateVerificationFee = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/auth/admin/seller-verification-fee`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ amount: Number(verificationFee || 0) })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to update verification fee');
      setVerificationFee(Number(data.fee || 0));
      setMessage('Verified badge subscription fee updated');
      fetchData();
    } catch (err) {
      setMessage(err.message || 'Failed to update verification fee');
    }
  };

  const togglePayoutOrder = (orderId) => {
    setPayoutForm((f) => ({
      ...f,
      orderIds: f.orderIds.includes(orderId)
        ? f.orderIds.filter((id) => id !== orderId)
        : [...f.orderIds, orderId]
    }));
  };

  const createPayout = async (e) => {
    if (e) e.preventDefault();
    if (!token) return;
    if (!payoutForm.sellerId || !payoutForm.orderIds.length) {
      setMessage('Choose a seller and at least one eligible order to cover.');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/payouts/admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          seller: payoutForm.sellerId,
          orderIds: payoutForm.orderIds,
          method: payoutForm.method,
          transactionRef: payoutForm.transactionRef,
          notes: payoutForm.notes
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to record payout');
      setMessage(data.message || 'Payout recorded');
      setPayoutForm({ sellerId: '', orderIds: [], method: 'bKash', transactionRef: '', notes: '' });
      fetchData();
    } catch (err) {
      setMessage(err.message || 'Failed to record payout');
    }
  };

  const markPayoutPaid = async (payoutId) => {
    if (!token) return;
    const transactionRef = String(paidRef[payoutId] || '').trim();
    if (!transactionRef) {
      setMessage('Enter the transaction reference for this payout first.');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/payouts/${payoutId}/paid`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ transactionRef })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to mark payout paid');
      setPayouts((prev) => prev.map((p) => (p._id === payoutId ? data.payout : p)));
      setMessage(data.message || 'Payout marked as paid');
      fetchData();
    } catch (err) {
      setMessage(err.message || 'Failed to mark payout paid');
    }
  };

  const updateCommissionRate = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/payouts/admin/commission`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ commissionRate: Number(commissionRate || 0) })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to update commission rate');
      setCommissionRate(Number(data.commissionRate || 0));
      setMessage('Commission rate updated');
      fetchData();
    } catch (err) {
      setMessage(err.message || 'Failed to update commission rate');
    }
  };

  const reviewVerifiedBadge = async (userId, action, waiveFee = false) => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/auth/admin/sellers/${userId}/verified-badge`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ action, waiveFee })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to update verified badge');
      setMessage('Verified badge status updated');
      fetchData();
    } catch (err) {
      setMessage(err.message || 'Failed to update verified badge');
    }
  };

  const toggleBlockUser = async (userId, isBlocked) => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/auth/users/${userId}/block`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ isBlocked })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'User update failed');
      setUsers((prev) => (Array.isArray(prev) ? prev.map((u) => (u._id === userId ? { ...u, isBlocked: data.user.isBlocked } : u)) : []));
      setMessage('User status updated');
    } catch (err) {
      setMessage(err.message || 'User update failed');
    }
  };

  const onCouponFormChange = (field, value) => {
    setCouponForm((prev) => ({ ...prev, [field]: value }));
  };

  const onAdminFormChange = (field, value) => {
    setAdminForm((prev) => ({ ...prev, [field]: value }));
  };

  const createAdmin = async () => {
    if (!token) return;

    setCreatingAdmin(true);
    try {
      const res = await fetch(`${API_BASE}/auth/admin/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: adminForm.name,
          email: adminForm.email,
          phone: adminForm.phone,
          password: adminForm.password
        })
      });

      const data = await res.json();
      if (!res.ok) {
        const validationMessage = Array.isArray(data.errors) && data.errors.length
          ? data.errors[0].msg
          : null;
        throw new Error(validationMessage || data.message || 'Failed to create admin');
      }

      setMessage(data.message || 'New admin created successfully');
      setAdminForm({ name: '', email: '', phone: '', password: '' });
      fetchData();
    } catch (err) {
      setMessage(err.message || 'Failed to create admin');
    } finally {
      setCreatingAdmin(false);
    }
  };

  const submitCoupon = async () => {
    if (!token) return;

    const payload = {
      code: couponForm.code,
      type: couponForm.type,
      value: Number(couponForm.value || 0),
      minOrderAmount: Number(couponForm.minOrderAmount || 0),
      maxDiscount: couponForm.maxDiscount === '' ? null : Number(couponForm.maxDiscount),
      usageLimit: couponForm.usageLimit === '' ? null : Number(couponForm.usageLimit),
      minItemCount: couponForm.minItemCount === '' ? 0 : Number(couponForm.minItemCount),
      perUserLimit: couponForm.perUserLimit === '' ? null : Number(couponForm.perUserLimit),
      maxUsers: couponForm.maxUsers === '' ? null : Number(couponForm.maxUsers),
      startsAt: couponForm.startsAt || undefined,
      expiresAt: couponForm.expiresAt || undefined,
      isActive: Boolean(couponForm.isActive),
      isFeatured: Boolean(couponForm.isFeatured),
      collectible: Boolean(couponForm.collectible),
      featuredTitle: couponForm.featuredTitle || 'VIP Promo Code',
      featuredSubtitle: couponForm.featuredSubtitle || 'Use promo code below at checkout to unlock instant discounts.'
    };

    try {
      const endpoint = editingCouponId
        ? `${API_BASE}/coupons/admin/${editingCouponId}`
        : `${API_BASE}/coupons/admin`;
      const method = editingCouponId ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to save coupon');

      setMessage(editingCouponId ? 'Coupon updated successfully' : 'Coupon created successfully');
      resetCouponForm();
      fetchData();
    } catch (err) {
      setMessage(err.message || 'Failed to save coupon');
    }
  };

  const startEditCoupon = (coupon) => {
    setEditingCouponId(coupon._id);
    setCouponForm({
      code: coupon.code || '',
      type: coupon.type || 'percentage',
      value: coupon.value ?? '',
      minOrderAmount: coupon.minOrderAmount ?? 0,
      maxDiscount: coupon.maxDiscount ?? '',
      usageLimit: coupon.usageLimit ?? '',
      minItemCount: coupon.minItemCount ?? '',
      perUserLimit: coupon.perUserLimit ?? '',
      maxUsers: coupon.maxUsers ?? '',
      startsAt: toDateTimeLocal(coupon.startsAt),
      expiresAt: toDateTimeLocal(coupon.expiresAt),
      isActive: Boolean(coupon.isActive),
      isFeatured: Boolean(coupon.isFeatured),
      collectible: Boolean(coupon.collectible),
      featuredTitle: coupon.featuredTitle || 'VIP Promo Code',
      featuredSubtitle: coupon.featuredSubtitle || 'Use promo code below at checkout to unlock instant discounts.'
    });
  };

  const toggleFeaturedCoupon = async (couponId, currentFeatured) => {
    if (!token) return;

    try {
      const res = await fetch(`${API_BASE}/coupons/admin/${couponId}/feature`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ isFeatured: !currentFeatured })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to update featured banner promo');

      setMessage(data.message || 'Featured banner promo updated successfully');
      fetchData();
    } catch (err) {
      setMessage(err.message || 'Failed to update featured promo');
    }
  };

  const toggleCouponStatus = async (couponId, isActive) => {
    if (!token) return;

    try {
      const res = await fetch(`${API_BASE}/coupons/admin/${couponId}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ isActive })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to update coupon status');

      setCoupons((prev) => prev.map((c) => (c._id === couponId ? data.coupon : c)));
      setMessage('Coupon status updated');
    } catch (err) {
      setMessage(err.message || 'Failed to update coupon status');
    }
  };

  const deleteCoupon = async (couponId) => {
    if (!token) return;

    try {
      const res = await fetch(`${API_BASE}/coupons/admin/${couponId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to delete coupon');

      setCoupons((prev) => prev.filter((c) => c._id !== couponId));
      setMessage('Coupon deleted');
      if (editingCouponId === couponId) resetCouponForm();
    } catch (err) {
      setMessage(err.message || 'Failed to delete coupon');
    }
  };

  const adminReviewFlashApp = async (appId, action, adminNote = '') => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/flash-sale/admin/${appId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, adminNote })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Action failed');
      setMessage(data.message || `Application ${action}d`);
      // Update local state
      setFlashSaleApps((prev) => prev.map((a) =>
        a._id === appId ? { ...a, status: action === 'approve' ? 'approved' : 'rejected', adminNote } : a
      ));
    } catch (err) {
      setMessage(err.message || 'Failed to review application');
    }
  };

  const updateGlobalFlashSaleTimer = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/dashboard/admin/flash-sale/timer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ endsAt: flashSaleTimer || null })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to update flash sale timer');
      setMessage('Global flash sale timer updated');
      fetchData();
    } catch (err) {
      setMessage(err.message || 'Failed to update flash sale timer');
    }
  };

  const selectedPayoutBalance = payoutBalances.find((b) => String(b.seller._id) === String(payoutForm.sellerId));

  return (
    <MarketplaceLayout>
      <SEO title="Admin Dashboard" description="OpenBazar admin dashboard." canonical="/admin/dashboard" noindex />
      <main className="max-w-6xl mx-auto p-4 space-y-6">
      <h1 className="text-2xl font-bold">Admin Dashboard</h1>
      <Link href="/admin/fraud-check" className="inline-flex items-center gap-2 rounded-xl bg-[#14532D] px-4 py-2 text-sm font-bold text-white hover:opacity-90">
        🔍 Fraud Check Tool — look up a buyer phone number
      </Link>

      {message && (
        <p className="rounded border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-700">
          {message}
        </p>
      )}

      {loading && <p>Loading dashboard...</p>}

      {!loading && dashboard && (
        <>
          <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatCard label="Total Visitors" value={dashboard.totalVisitors} />
            <StatCard label="Total Orders" value={dashboard.totalOrders} />
            <StatCard label="Total Products" value={dashboard.totalProducts} />
            <StatCard label="Products Sold" value={dashboard.totalProductsSold} />
            <StatCard label="Total Sales" value={`৳${Number(dashboard.totalSales || 0).toFixed(2)}`} />
            <StatCard label="Total Sellers" value={dashboard.totalSellers} />
            <StatCard label="Commission" value={`৳${Number(dashboard.totalCommission || 0).toFixed(2)}`} />
            <StatCard label="Avg. Order" value={`৳${(Number(dashboard.totalSales || 0) / (Number(dashboard.totalOrders) || 1)).toFixed(2)}`} />
          </section>

          {/* ─── Visitor Analytics ─── */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold text-slate-800">Visitor Analytics</h2>
              <p className="text-xs text-slate-500">Last 14 days performance</p>
            </div>
            
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Daily Stats */}
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-600 uppercase tracking-wider">Daily Visits</h3>
                <div className="flex h-48 items-end gap-1 border-b border-slate-100 pb-2">
                  {(dashboard.historicalVisitors || []).slice().reverse().map((v, i) => {
                    const dailyCounts = (dashboard.historicalVisitors || []).map(d => Number(d.count) || 0);
                    const max = Math.max(...dailyCounts, 1);
                    const height = ((Number(v.count) || 0) / max) * 100;
                    return (
                      <div key={v.day} className="group relative flex-1">
                        <div 
                          style={{ height: `${height}%` }}
                          className="w-full rounded-t bg-mango-500 transition-all group-hover:bg-mango-600"
                        ></div>
                        {/* Tooltip */}
                        <div className="absolute bottom-full left-1/2 mb-2 hidden -translate-x-1/2 rounded bg-slate-800 px-2 py-1 text-[10px] text-white group-hover:block whitespace-nowrap z-10">
                          {v.day}: {v.count} visitors
                        </div>
                        <div className="mt-1 text-[8px] text-slate-400 rotate-45 origin-left">{v.day.slice(5)}</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Hourly Stats (Current Day) */}
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-600 uppercase tracking-wider">Hourly Breakdown (Today)</h3>
                <div className="flex h-48 items-end gap-1 border-b border-slate-100 pb-2">
                  {Array.from({ length: 24 }).map((_, hour) => {
                    const today = (dashboard.historicalVisitors || [])[0];
                    const hourlyData = today?.hourly || {};
                    const count = Number(hourlyData[hour] || hourlyData[String(hour)] || 0);
                    const hourlyValues = Object.values(hourlyData).map(v => Number(v) || 0);
                    const maxHourly = Math.max(...hourlyValues, 1);
                    const height = (count / maxHourly) * 100;
                    return (
                      <div key={hour} className="group relative flex-1">
                        <div 
                          style={{ height: `${height}%` }}
                          className="w-full rounded-t bg-brand-500 transition-all group-hover:bg-brand-700"
                        ></div>
                        <div className="absolute bottom-full left-1/2 mb-2 hidden -translate-x-1/2 rounded bg-slate-800 px-2 py-1 text-[10px] text-white group-hover:block whitespace-nowrap z-10">
                          {hour}:00 - {count} visits
                        </div>
                        <div className="mt-1 text-[8px] text-slate-400">{hour}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <h2 className="text-lg font-semibold mb-3">Top Selling Products</h2>
            {!dashboard.topSellingProducts?.length ? (
              <p className="text-sm text-gray-500">No sales data yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {dashboard.topSellingProducts.map((item) => (
                  <li key={item.productId} className="flex justify-between border-b pb-2">
                    <span>{item.name}</span>
                    <span className="font-medium">Sold: {item.soldQuantity}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 border-b pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-800">Manage Product Listings & Prices</h2>
                <p className="text-xs text-slate-500">Edit prices, discount %, sale dates, status, or mark Out of Stock. Use One-Click Save All to update everything at once.</p>
              </div>
              <div className="flex items-center gap-3">
                {modifiedProductIds.size > 0 && (
                  <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800 border border-amber-300">
                    ⚡ {modifiedProductIds.size} unsaved change{modifiedProductIds.size > 1 ? 's' : ''}
                  </span>
                )}
                <button
                  type="button"
                  disabled={savingAllProducts}
                  onClick={saveAllProducts}
                  className="flex items-center gap-2 rounded-xl bg-brand-700 px-5 py-2 text-sm font-extrabold text-white shadow-md disabled:opacity-50 transition-all cursor-pointer"
                >
                  {savingAllProducts ? '💾 Saving All...' : '💾 Save All Changes'}
                </button>
              </div>
            </div>

            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left border-b bg-slate-50">
                  <th className="py-2.5 px-3">Product</th>
                  <th className="py-2.5 px-3">Seller</th>
                  <th className="py-2.5 px-3">Sale Type</th>
                  <th className="py-2.5 px-3">Base Price</th>
                  <th className="py-2.5 px-3">Sale %</th>
                  <th className="py-2.5 px-3">Sale Price</th>
                  <th className="py-2.5 px-3">Sale Start</th>
                  <th className="py-2.5 px-3">Sale End</th>
                  <th className="py-2.5 px-3 text-center">Out of Stock</th>
                  <th className="py-2.5 px-3 text-center">Approved</th>
                  <th className="py-2.5 px-3 text-center">Active</th>
                  <th className="py-2.5 px-3 text-center" title="OpenBazar Choice — curated collection. Fast delivery (1-3 days) only where the second box is ticked.">Choice</th>
                  <th className="py-2.5 px-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => {
                  const isOut = Boolean(p.isOutOfStock || (p.stock !== undefined && p.stock <= 0));
                  return (
                    <tr key={p._id} className={`border-b align-middle ${isOut ? 'bg-red-50/40' : ''}`}>
                      <td className="py-3 px-3 font-medium text-slate-900">{p.name}</td>
                      <td className="py-3 px-3 text-slate-600">{p.seller?.name || 'N/A'}</td>
                      <td className="py-3 px-3">
                        <select
                          className="w-32 rounded border border-slate-300 px-2 py-1 bg-white"
                          value={p.saleType || 'regular'}
                          onChange={(e) => onProductFieldChange(p._id, 'saleType', e.target.value)}
                        >
                          <option value="regular">Regular</option>
                          <option value="sale">Flash Sale</option>
                          <option value="preorder">Preorder</option>
                        </select>
                      </td>
                      <td className="py-3 px-3">
                        <input
                          className="w-24 border border-slate-300 rounded px-2 py-1 font-semibold text-slate-900 bg-white"
                          type="number"
                          min="0"
                          value={p.price ?? 0}
                          onChange={(e) => onProductFieldChange(p._id, 'price', Number(e.target.value))}
                        />
                      </td>
                      <td className="py-3 px-3">
                        <input
                          className="w-24 border border-slate-300 rounded px-2 py-1 font-semibold text-slate-900 bg-white"
                          type="number"
                          min="0"
                          max="100"
                          value={p.salePercent ?? 0}
                          onChange={(e) => {
                            const newSalePercent = e.target.value === '' ? 0 : Number(e.target.value);
                            const basePrice = Number(p.price) || 0;
                            onProductFieldChange(p._id, 'salePercent', newSalePercent);
                            if (newSalePercent > 0 && basePrice > 0) {
                              const calculatedDiscount = Number((basePrice * (1 - newSalePercent / 100)).toFixed(2));
                              onProductFieldChange(p._id, 'discountPrice', calculatedDiscount);
                            } else {
                              onProductFieldChange(p._id, 'discountPrice', null);
                            }
                          }}
                        />
                      </td>
                      <td className="py-3 px-3">
                        <input
                          className="w-24 border border-slate-300 rounded px-2 py-1 font-semibold text-slate-900 bg-white"
                          type="number"
                          min="0"
                          value={p.discountPrice ?? ''}
                          placeholder="auto"
                          title="Sale price after discount (auto-calculated from Sale %)"
                          onChange={(e) => onProductFieldChange(
                            p._id,
                            'discountPrice',
                            e.target.value === '' ? null : Number(e.target.value)
                          )}
                        />
                      </td>
                      <td className="py-3 px-3">
                        <input
                          className="w-44 rounded border border-slate-300 px-2 py-1 bg-white text-xs"
                          type="datetime-local"
                          value={toDateTimeLocal(p.saleStartAt)}
                          onChange={(e) => onProductFieldChange(p._id, 'saleStartAt', e.target.value || null)}
                        />
                      </td>
                      <td className="py-3 px-3">
                        <input
                          className="w-44 rounded border border-slate-300 px-2 py-1 bg-white text-xs"
                          type="datetime-local"
                          value={toDateTimeLocal(p.saleEndAt)}
                          onChange={(e) => onProductFieldChange(p._id, 'saleEndAt', e.target.value || null)}
                        />
                      </td>
                      <td className="py-3 px-3 text-center">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            className="w-4 h-4 rounded text-red-600 focus:ring-red-500 cursor-pointer"
                            checked={isOut}
                            onChange={(e) => onProductFieldChange(p._id, 'isOutOfStock', e.target.checked)}
                          />
                          {isOut && (
                            <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700 uppercase">
                              Out
                            </span>
                          )}
                        </label>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded text-brand-700 focus:ring-brand-500 cursor-pointer"
                          checked={Boolean(p.isApproved)}
                          onChange={(e) => onProductFieldChange(p._id, 'isApproved', e.target.checked)}
                        />
                      </td>
                      <td className="py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded text-green-600 focus:ring-green-500 cursor-pointer"
                          checked={Boolean(p.isActive)}
                          onChange={(e) => onProductFieldChange(p._id, 'isActive', e.target.checked)}
                        />
                      </td>
                      {/* Phase 4 — OpenBazar Choice. Fast delivery is a
                          separate promise: 1-3 days ONLY where ticked. */}
                      <td className="py-3 px-3 text-center">
                        <div className="flex flex-col items-center gap-1">
                          <label className="inline-flex items-center gap-1 cursor-pointer" title="Mark as OpenBazar Choice">
                            <input
                              type="checkbox"
                              className="w-4 h-4 rounded text-brand-700 focus:ring-brand-500 cursor-pointer"
                              checked={Boolean(p.isChoice)}
                              onChange={(e) => onProductFieldChange(p._id, 'isChoice', e.target.checked)}
                            />
                            <span className="text-[11px] font-bold text-brand-700">Choice</span>
                          </label>
                          {Boolean(p.isChoice) && (
                            <label className="inline-flex items-center gap-1 cursor-pointer" title="Promise 1-3 day delivery for this Choice product only">
                              <input
                                type="checkbox"
                                className="w-3.5 h-3.5 rounded text-mango-500 focus:ring-mango-500 cursor-pointer"
                                checked={Boolean(p.choiceFastDelivery)}
                                onChange={(e) => onProductFieldChange(p._id, 'choiceFastDelivery', e.target.checked)}
                              />
                              <span className="text-[10px] font-semibold text-mango-600">1–3 day delivery</span>
                            </label>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <div className="flex gap-2 justify-center">
                          <button
                            className="rounded bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-700"
                            onClick={() => updateProduct(p._id, {
                              price: Number(p.price) || 0,
                              saleType: p.saleType,
                              salePercent: Number(p.salePercent) || 0,
                              discountPrice: p.discountPrice !== null && p.discountPrice !== undefined ? Number(p.discountPrice) : null,
                              saleStartAt: p.saleStartAt || null,
                              saleEndAt: p.saleEndAt || null,
                              isApproved: p.isApproved,
                              isActive: p.isActive,
                              isOutOfStock: isOut,
                              stock: isOut ? 0 : (p.stock ?? 9999),
                              isChoice: Boolean(p.isChoice),
                              choiceFastDelivery: Boolean(p.choiceFastDelivery),
                              flashSalePerUserLimit: p.flashSalePerUserLimit ?? null,
                            })}
                          >
                            Save
                          </button>
                          <button
                            className="rounded bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700"
                            onClick={() => deleteProduct(p._id)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {/* ─── Orders Management ─── */}
          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <h2 className="mb-3 text-lg font-semibold">Order Management ({orders.length})</h2>
            {!orders.length ? (
              <p className="text-sm text-gray-500">No orders yet.</p>
            ) : (
              <div className="space-y-2 max-h-[600px] overflow-y-auto">
                {orders.map((order) => (
                  <AdminOrderRow
                    key={order._id}
                    order={order}
                    token={token}
                    apiBase={API_BASE}
                    onUpdate={(updated) =>
                      setOrders((prev) => prev.map((o) => (o._id === updated._id ? { ...o, ...updated } : o)))
                    }
                    onMsg={setMessage}
                  />
                ))}
              </div>
            )}
          </section>

          {/* ─── Returns & Refunds ─── */}
          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">Returns &amp; Refunds ({returns.length})</h2>
                <p className="text-xs text-slate-500">Buyers can request a return within 7 days of delivery. Refunds are recorded by admin only, with method + amount + transaction reference — never auto-marked paid.</p>
              </div>
              <button className="rounded border px-3 py-1 text-xs" onClick={fetchData}>Refresh</button>
            </div>
            {!returns.length ? (
              <p className="mt-3 text-sm text-gray-500">No return requests yet.</p>
            ) : (
              <div className="mt-3 space-y-3">
                {returns.map((ret) => (
                  <AdminReturnRow key={ret._id} ret={ret} onAction={adminReturnAction} />
                ))}
              </div>
            )}
          </section>

          {/* ─── Seller Payouts ─── */}
          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">Seller Payouts ({payouts.length})</h2>
                <p className="text-xs text-slate-500">Payouts are records only — pay the seller outside the system (bKash / bank transfer), then record it here with the transaction reference. No money moves through OpenBazar. Amounts are computed from each seller&apos;s own delivered + paid order items minus commission, never typed in by hand.</p>
              </div>
              <button className="rounded border px-3 py-1 text-xs" onClick={fetchData}>Refresh</button>
            </div>

            {/* Commission rate */}
            <div className="mt-4 rounded-xl border border-[#14532D]/20 bg-[#FFFBF2] p-4">
              <h3 className="text-sm font-bold text-[#14532D]">Commission rate</h3>
              <p className="mt-1 text-xs text-slate-500">Default 0% until set — sellers keep the full gross on their orders while the rate is 0%. The same rate is used for the per-order split sellers see and for payout computation.</p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <input
                  className="w-32 rounded border border-slate-200 px-3 py-2 text-sm"
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={commissionRate}
                  onChange={(e) => setCommissionRate(e.target.value)}
                />
                <span className="text-sm text-slate-600">%</span>
                <button className="rounded bg-[#14532D] px-4 py-2 text-sm font-bold text-white hover:opacity-90" onClick={updateCommissionRate}>
                  Save rate
                </button>
                <span className="text-xs text-slate-500">Current rate: {Number(commissionRate || 0)}%</span>
              </div>
            </div>

            {/* Pending balances */}
            <h3 className="mt-5 text-sm font-bold">Pending balances</h3>
            {!payoutBalances.length ? (
              <p className="mt-2 text-sm text-gray-500">No seller has delivered + paid earnings yet.</p>
            ) : (
              <div className="mt-2 space-y-2">
                {payoutBalances.map((b) => (
                  <div key={b.seller._id} className="rounded-xl border border-slate-200 p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold">{b.seller.storeName || b.seller.name} <span className="font-normal text-slate-500">({b.seller.email})</span></p>
                      <p className="font-black text-[#14532D]">Pending ৳{Number(b.pendingBalance).toFixed(2)}</p>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Gross ৳{Number(b.grossEarnings).toFixed(2)} · Commission ৳{Number(b.commissionTotal).toFixed(2)} · Net ৳{Number(b.netEarnings).toFixed(2)} · Already paid out ৳{Number(b.paidOut).toFixed(2)} · {(b.eligibleOrders || []).length} eligible order(s)
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Record a payout */}
            <h3 className="mt-5 text-sm font-bold">Record a payout</h3>
            <form onSubmit={createPayout} className="mt-2 space-y-3 rounded-xl border border-slate-200 p-3">
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600">Seller</label>
                  <select
                    className="w-full rounded border border-slate-200 px-3 py-2 text-sm"
                    value={payoutForm.sellerId}
                    onChange={(e) => setPayoutForm((f) => ({ ...f, sellerId: e.target.value, orderIds: [] }))}
                  >
                    <option value="">— Choose a seller —</option>
                    {payoutBalances.map((b) => (
                      <option key={b.seller._id} value={b.seller._id}>
                        {b.seller.storeName || b.seller.name} ({b.seller.email}) — pending ৳{Number(b.pendingBalance).toFixed(2)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600">Method</label>
                  <select
                    className="w-full rounded border border-slate-200 px-3 py-2 text-sm"
                    value={payoutForm.method}
                    onChange={(e) => setPayoutForm((f) => ({ ...f, method: e.target.value }))}
                  >
                    <option value="bKash">bKash</option>
                    <option value="bank">Bank transfer</option>
                  </select>
                </div>
              </div>

              {payoutForm.sellerId && (
                <div>
                  <p className="mb-1 text-xs font-bold text-slate-600">
                    Eligible orders for this seller
                    {selectedPayoutBalance ? ` — pending ৳${Number(selectedPayoutBalance.pendingBalance).toFixed(2)}` : ''}
                  </p>
                  {!(selectedPayoutBalance?.eligibleOrders || []).length ? (
                    <p className="text-xs text-slate-500">No eligible (delivered + paid) orders for this seller.</p>
                  ) : (
                    <div className="space-y-1">
                      {selectedPayoutBalance.eligibleOrders.map((o) => (
                        <label key={o._id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-100 px-3 py-2 text-xs hover:bg-slate-50">
                          <input
                            type="checkbox"
                            checked={payoutForm.orderIds.includes(String(o._id))}
                            onChange={() => togglePayoutOrder(String(o._id))}
                          />
                          <span>#{String(o._id).slice(-8).toUpperCase()} · {new Date(o.createdAt).toLocaleDateString()} · {o.status} · Gross ৳{Number(o.gross).toFixed(2)} · Net ৳{Number(o.net).toFixed(2)}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-3 md:grid-cols-2">
                <input
                  className="rounded border border-slate-200 px-3 py-2 text-sm"
                  placeholder="Transaction reference (bKash TrxID / bank ref)"
                  value={payoutForm.transactionRef}
                  onChange={(e) => setPayoutForm((f) => ({ ...f, transactionRef: e.target.value }))}
                />
                <input
                  className="rounded border border-slate-200 px-3 py-2 text-sm"
                  placeholder="Notes (optional)"
                  value={payoutForm.notes}
                  onChange={(e) => setPayoutForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </div>
              <button type="submit" className="rounded bg-[#EA580C] px-4 py-2 text-sm font-bold text-white hover:opacity-90">
                Record payout
              </button>
              <p className="text-[11px] text-slate-500">Amounts are computed server-side from the selected orders. Record the payout only after you have actually paid the seller.</p>
            </form>

            {/* Payout history */}
            <h3 className="mt-5 text-sm font-bold">Payout history</h3>
            {!payouts.length ? (
              <p className="mt-2 text-sm text-gray-500">No payouts recorded yet.</p>
            ) : (
              <div className="mt-2 space-y-2">
                {payouts.map((p) => (
                  <div key={p._id} className="rounded-xl border border-slate-200 p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold">
                          {p.seller?.sellerApplication?.storeName || p.seller?.name || 'Seller'} — ৳{Number(p.netAmount).toFixed(2)} net
                          <span className="font-normal text-slate-500"> (gross ৳{Number(p.grossAmount).toFixed(2)} − commission ৳{Number(p.commissionAmount).toFixed(2)} at {Number(p.commissionRate ?? 0)}%)</span>
                        </p>
                        <p className="text-xs text-slate-500">
                          {p.method} {p.transactionRef ? `· Ref: ${p.transactionRef}` : '· No transaction reference yet'} · {(p.orders || []).length} order(s) · Recorded {new Date(p.requestedAt || p.createdAt).toLocaleDateString()}
                          {p.paidAt ? ` · Paid ${new Date(p.paidAt).toLocaleDateString()}` : ''}
                          {p.createdBy ? ` · By ${p.createdBy.name || ''}` : ''}
                        </p>
                        {p.notes && <p className="mt-1 text-xs text-slate-500">{p.notes}</p>}
                      </div>
                      <span className={`rounded-full px-3 py-0.5 text-xs font-black uppercase ${p.status === 'paid' ? 'bg-green-100 text-green-700' : p.status === 'failed' ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'}`}>
                        {p.status}
                      </span>
                    </div>
                    {p.status === 'pending' && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <input
                          className="w-64 rounded border border-slate-200 px-3 py-1.5 text-xs"
                          placeholder="Transaction reference to mark paid"
                          value={paidRef[p._id] || ''}
                          onChange={(e) => setPaidRef((r) => ({ ...r, [p._id]: e.target.value }))}
                        />
                        <button className="rounded bg-[#14532D] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90" onClick={() => markPayoutPaid(p._id)}>
                          Mark paid
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <h2 className="text-lg font-semibold mb-3">Verified Badge Subscription Fee</h2>
            <div className="flex flex-wrap items-center gap-3">
              <input
                className="w-48 rounded border border-slate-200 px-3 py-2 text-sm"
                type="number"
                min="0"
                step="0.01"
                value={verificationFee}
                onChange={(e) => setVerificationFee(e.target.value)}
              />
              <button className="rounded bg-black px-4 py-2 text-sm text-white" onClick={updateVerificationFee}>
                Update Fee
              </button>
            </div>
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-4 space-y-4">
            <h2 className="text-lg font-semibold">Coupon Manager</h2>

            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              <input
                className="rounded border border-slate-200 px-3 py-2 text-sm"
                placeholder="Code (e.g. EID150)"
                value={couponForm.code}
                onChange={(e) => onCouponFormChange('code', e.target.value.toUpperCase())}
              />
              <select
                className="rounded border border-slate-200 px-3 py-2 text-sm"
                value={couponForm.type}
                onChange={(e) => onCouponFormChange('type', e.target.value)}
              >
                <option value="percentage">Percentage</option>
                <option value="fixed">Fixed</option>
              </select>
              <input
                className="rounded border border-slate-200 px-3 py-2 text-sm"
                type="number"
                min="0"
                step="0.01"
                placeholder="Value"
                value={couponForm.value}
                onChange={(e) => onCouponFormChange('value', e.target.value)}
              />
              <input
                className="rounded border border-slate-200 px-3 py-2 text-sm"
                type="number"
                min="0"
                step="0.01"
                placeholder="Min order amount"
                value={couponForm.minOrderAmount}
                onChange={(e) => onCouponFormChange('minOrderAmount', e.target.value)}
              />
              <input
                className="rounded border border-slate-200 px-3 py-2 text-sm"
                type="number"
                min="0"
                step="0.01"
                placeholder="Max discount (optional)"
                value={couponForm.maxDiscount}
                onChange={(e) => onCouponFormChange('maxDiscount', e.target.value)}
              />
              <input
                className="rounded border border-slate-200 px-3 py-2 text-sm"
                type="number"
                min="1"
                placeholder="Total usage limit — all users (optional)"
                value={couponForm.usageLimit}
                onChange={(e) => onCouponFormChange('usageLimit', e.target.value)}
                title="Max total times this coupon can be redeemed across all users."
              />
              <input
                className="rounded border border-slate-200 px-3 py-2 text-sm"
                type="number"
                min="0"
                placeholder="Min items in cart (e.g. 4 = needs ≥4 items)"
                value={couponForm.minItemCount}
                onChange={(e) => onCouponFormChange('minItemCount', e.target.value)}
                title="Coupon only applies when cart has AT LEAST this many items. 0 = no restriction."
              />
              <input
                className="rounded border border-slate-200 px-3 py-2 text-sm"
                type="number"
                min="1"
                placeholder="Max uses per user (optional)"
                value={couponForm.perUserLimit}
                onChange={(e) => onCouponFormChange('perUserLimit', e.target.value)}
                title="Max number of times a single user can redeem this coupon."
              />
              <input
                className="rounded border border-slate-200 px-3 py-2 text-sm"
                type="number"
                min="1"
                placeholder="Max distinct users (optional)"
                value={couponForm.maxUsers}
                onChange={(e) => onCouponFormChange('maxUsers', e.target.value)}
                title="Max number of distinct users who can ever use this coupon."
              />
              <input
                className="rounded border border-slate-200 px-3 py-2 text-sm"
                type="datetime-local"
                value={couponForm.startsAt}
                onChange={(e) => onCouponFormChange('startsAt', e.target.value)}
              />
              <input
                className="rounded border border-slate-200 px-3 py-2 text-sm"
                type="datetime-local"
                value={couponForm.expiresAt}
                onChange={(e) => onCouponFormChange('expiresAt', e.target.value)}
              />
            </div>

            {/* Featured Banner Settings */}
            <div className="rounded-xl border border-purple-200 bg-purple-50/50 p-3 space-y-3">
              <label className="inline-flex items-center gap-2 text-sm font-bold text-purple-900 cursor-pointer">
                <input
                  type="checkbox"
                  className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500"
                  checked={Boolean(couponForm.isFeatured)}
                  onChange={(e) => onCouponFormChange('isFeatured', e.target.checked)}
                />
                ⭐ Feature as Homepage VIP Promo Code Banner
              </label>

            {/* Phase 4 — collectible vouchers appear in the Voucher Centre
                so buyers can save them to My Vouchers. */}
            <label className="inline-flex items-center gap-2 text-sm font-bold text-brand-700 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 rounded text-brand-700 focus:ring-brand-500"
                checked={Boolean(couponForm.collectible)}
                onChange={(e) => onCouponFormChange('collectible', e.target.checked)}
              />
              🎟️ Collectible — show in the Voucher Centre so buyers can collect it
            </label>

              {couponForm.isFeatured && (
                <div className="grid gap-3 sm:grid-cols-2 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-purple-900 mb-1">Banner Title</label>
                    <input
                      className="w-full rounded border border-purple-200 bg-white px-3 py-1.5 text-xs"
                      placeholder="e.g. VIP Promo Code or EID Special"
                      value={couponForm.featuredTitle}
                      onChange={(e) => onCouponFormChange('featuredTitle', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-purple-900 mb-1">Banner Subtitle</label>
                    <input
                      className="w-full rounded border border-purple-200 bg-white px-3 py-1.5 text-xs"
                      placeholder="e.g. Use promo code below at checkout to unlock instant discounts."
                      value={couponForm.featuredSubtitle}
                      onChange={(e) => onCouponFormChange('featuredSubtitle', e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(couponForm.isActive)}
                  onChange={(e) => onCouponFormChange('isActive', e.target.checked)}
                />
                Active
              </label>
              <button className="rounded bg-black px-4 py-2 text-sm text-white" onClick={submitCoupon}>
                {editingCouponId ? 'Update Coupon' : 'Create Coupon'}
              </button>
              {editingCouponId && (
                <button className="rounded border px-4 py-2 text-sm" onClick={resetCouponForm}>
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="border-b text-left">
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Value</th>
                    <th className="py-2 pr-3">Min Order</th>
                    <th className="py-2 pr-3">Used</th>
                    <th className="py-2 pr-3">VIP Banner</th>
                    <th className="py-2 pr-3">Start</th>
                    <th className="py-2 pr-3">Expires</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {coupons.map((coupon) => (
                    <tr key={coupon._id} className="border-b">
                      <td className="py-2 pr-3 font-semibold">{coupon.code}</td>
                      <td className="py-2 pr-3 capitalize">{coupon.type}</td>
                      <td className="py-2 pr-3">{coupon.type === 'percentage' ? `${coupon.value}%` : `৳${Number(coupon.value || 0).toFixed(2)}`}</td>
                      <td className="py-2 pr-3">৳{Number(coupon.minOrderAmount || 0).toFixed(2)}</td>
                      <td className="py-2 pr-3">{coupon.usedCount}{coupon.usageLimit ? ` / ${coupon.usageLimit}` : ''}</td>
                      <td className="py-2 pr-3">
                        {coupon.isFeatured ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-bold text-purple-700">
                            ⭐ Featured
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2 pr-3">{coupon.startsAt ? new Date(coupon.startsAt).toLocaleString() : '-'}</td>
                      <td className="py-2 pr-3">{coupon.expiresAt ? new Date(coupon.expiresAt).toLocaleString() : '-'}</td>
                      <td className="py-2 pr-3">{coupon.isActive ? 'Active' : 'Inactive'}</td>
                      <td className="py-2 pr-3">
                        <div className="flex flex-wrap gap-2">
                          <button
                            className={`rounded border px-2 py-1 text-xs font-bold transition ${
                              coupon.isFeatured
                                ? 'border-purple-300 bg-purple-100 text-purple-800 hover:bg-purple-200'
                                : 'border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100'
                            }`}
                            onClick={() => toggleFeaturedCoupon(coupon._id, coupon.isFeatured)}
                          >
                            {coupon.isFeatured ? '⭐ Remove Banner' : '⭐ Set Banner Promo'}
                          </button>
                          <button className="rounded border px-2 py-1 text-xs" onClick={() => startEditCoupon(coupon)}>Edit</button>
                          <button className="rounded border px-2 py-1 text-xs" onClick={() => toggleCouponStatus(coupon._id, !coupon.isActive)}>
                            {coupon.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                          <button className="rounded border border-red-300 px-2 py-1 text-xs text-red-600" onClick={() => deleteCoupon(coupon._id)}>
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!coupons.length && (
                    <tr>
                      <td className="py-3 text-slate-500" colSpan={10}>No coupons created yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <h2 className="text-lg font-semibold mb-3">Flash Sale Manager</h2>
            <div className="grid gap-3 text-sm md:grid-cols-3">
              <div className="rounded border border-mango-100 bg-mango-50 p-3">
                <p className="text-xs uppercase text-mango-600">Live status</p>
                <p className="mt-1 font-semibold">{flashSale?.status === 'active' ? 'Active' : 'Inactive'}</p>
              </div>
              <div className="rounded border border-mango-100 bg-mango-50 p-3">
                <p className="text-xs uppercase text-mango-600">Active sale products</p>
                <p className="mt-1 font-semibold">{flashSale?.count || 0}</p>
              </div>
              <div className="rounded border border-mango-100 bg-mango-50 p-3">
                <p className="text-xs uppercase text-mango-600">Next sale ends</p>
                <p className="mt-1 font-semibold">{flashSale?.nextEndsAt ? new Date(flashSale.nextEndsAt).toLocaleString() : 'No active sale'}</p>
              </div>
            </div>
            
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded border border-slate-200 bg-slate-50 p-3">
              <div>
                <p className="text-sm font-semibold">Override Global Flash Sale Countdown</p>
                <p className="text-xs text-slate-500">Leave empty to auto-calculate from product end times.</p>
              </div>
              <input
                className="rounded border border-slate-300 px-3 py-2 text-sm"
                type="datetime-local"
                value={flashSaleTimer}
                onChange={(e) => setFlashSaleTimer(e.target.value)}
              />
              <button
                className="rounded bg-black px-4 py-2 text-sm text-white"
                onClick={updateGlobalFlashSaleTimer}
              >
                Set Global Timer
              </button>
            </div>
            
            <p className="mt-3 text-sm text-slate-600">
              Use the product table above to turn products into flash-sale items, set discount prices, and choose the sale window.
            </p>
          </section>

          {/* ─── Flash Sale Applications from Sellers ─── */}
          <section className="rounded-lg border border-mango-100 bg-white p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">⚡ Flash Sale Applications</h2>
                <p className="text-xs text-slate-500">Review seller requests to put their products on flash sale.</p>
              </div>
              <div className="flex gap-2">
                {['all', 'pending', 'approved', 'rejected'].map((f) => (
                  <button key={f} onClick={() => setFlashAppFilter(f)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                      flashAppFilter === f ? 'bg-mango-500 text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}>
                    {f}
                  </button>
                ))}
              </div>
            </div>

            {(() => {
              const filtered = flashSaleApps.filter(a => flashAppFilter === 'all' || a.status === flashAppFilter);
              if (!filtered.length) return <p className="text-sm text-slate-400">No applications found.</p>;
              return (
                <div className="space-y-3">
                  {filtered.map((app) => {
                    const statusColors = {
                      pending: 'bg-yellow-50 border-yellow-200',
                      approved: 'bg-green-50 border-green-200',
                      rejected: 'bg-red-50 border-red-200'
                    }[app.status] || 'bg-slate-50 border-slate-200';
                    return (
                      <div key={app._id} className={`rounded-xl border p-4 ${statusColors}`}>
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="font-semibold">{app.product?.name || 'Unknown Product'}</p>
                            <p className="text-xs text-slate-500">
                              Seller: <strong>{app.seller?.name}</strong> · {app.seller?.email}
                            </p>
                            <p className="text-xs text-slate-500">{app.product?.category}</p>
                          </div>
                          <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${
                            app.status === 'pending' ? 'bg-yellow-200 text-yellow-800' :
                            app.status === 'approved' ? 'bg-green-200 text-green-800' : 'bg-red-200 text-red-800'
                          }`}>{app.status}</span>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
                          <span><strong>Discount:</strong> {app.requestedDiscount}%</span>
                          <span><strong>Flash Price:</strong> ৳{Number(app.requestedPrice).toFixed(0)}</span>
                          <span><strong>Start:</strong> {new Date(app.proposedStartAt).toLocaleString()}</span>
                          <span><strong>End:</strong> {new Date(app.proposedEndAt).toLocaleString()}</span>
                        </div>
                        {app.sellerNote && <p className="mt-2 text-xs text-slate-600"><strong>Seller note:</strong> {app.sellerNote}</p>}
                        {app.adminNote && <p className="mt-1 text-xs text-slate-600"><strong>Admin note:</strong> {app.adminNote}</p>}
                        {app.status === 'pending' && (
                          <AdminFlashReview appId={app._id} onReview={adminReviewFlashApp} />
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-4 overflow-x-auto">
            <h2 className="text-lg font-semibold mb-3">Seller Onboarding Applications</h2>
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left border-b">
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Identity</th>
                  <th className="py-2 pr-3">Bank Details</th>
                  <th className="py-2 pr-3">Phone</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sellerApplications.map((u) => (
                  <tr key={u._id} className="border-b align-top">
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-1 font-medium">
                        {u.sellerApplication?.realName || u.name}
                        {u.isSellerVerifiedBadge && <VerifiedBadge className="h-4 w-4" />}
                      </div>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-2 pr-3">
                      <p className="capitalize">{String(u.sellerApplication?.idType || '').replace('-', ' ')}</p>
                      <p className="text-xs text-slate-500">{u.sellerApplication?.idNumber || '-'}</p>
                    </td>
                    <td className="py-2 pr-3 max-w-[240px] whitespace-pre-wrap">{u.sellerApplication?.bankDetails || '-'}</td>
                    <td className="py-2 pr-3">{u.sellerApplication?.phoneNumber || '-'}</td>
                    <td className="py-2 pr-3 capitalize">{u.sellerApplication?.status || 'none'}</td>
                    <td className="py-2 pr-3">
                      <div className="mb-2 flex flex-wrap gap-2 text-xs">
                        {u.sellerApplication?.idDocumentUrl && (
                          <a className="underline" href={resolveImageSrc(u.sellerApplication.idDocumentUrl)} target="_blank" rel="noreferrer">ID Doc</a>
                        )}
                        {u.sellerApplication?.photoUrl && (
                          <a className="underline" href={resolveImageSrc(u.sellerApplication.photoUrl)} target="_blank" rel="noreferrer">Photo</a>
                        )}
                        {u.sellerApplication?.faceVerificationUrl && (
                          <a className="underline" href={resolveImageSrc(u.sellerApplication.faceVerificationUrl)} target="_blank" rel="noreferrer">Face Verify</a>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <button className="rounded border px-2 py-1 text-xs" onClick={() => reviewSellerApplication(u._id, 'approved')}>Approve Seller</button>
                        <button className="rounded border px-2 py-1 text-xs" onClick={() => reviewSellerApplication(u._id, 'rejected')}>Reject</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-4 overflow-x-auto">
            <h2 className="text-lg font-semibold mb-3">Verified Badge Requests</h2>
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left border-b">
                  <th className="py-2 pr-3">Seller</th>
                  <th className="py-2 pr-3">Tip Paid</th>
                  <th className="py-2 pr-3">Required Fee</th>
                  <th className="py-2 pr-3">Payment</th>
                  <th className="py-2 pr-3">Badge Status</th>
                  <th className="py-2 pr-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {badgeRequests.map((u) => (
                  <tr key={u._id} className="border-b align-top">
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-1 font-medium">
                        {u.name}
                        {u.isSellerVerifiedBadge && <VerifiedBadge className="h-4 w-4" />}
                      </div>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-2 pr-3">৳{Number(u.sellerVerification?.tipPaidAmount || 0).toFixed(2)}</td>
                    <td className="py-2 pr-3">৳{Number(u.sellerVerification?.subscriptionFeeAmount || 0).toFixed(2)}</td>
                    <td className="py-2 pr-3 capitalize">{u.sellerVerification?.paymentStatus || 'unpaid'}</td>
                    <td className="py-2 pr-3 capitalize">{u.sellerVerification?.badgeStatus || 'unverified'}</td>
                    <td className="py-2 pr-3">
                      <div className="flex flex-wrap gap-2">
                        <button className="rounded border px-2 py-1 text-xs" onClick={() => reviewVerifiedBadge(u._id, 'verify', false)}>Verify (Paid)</button>
                        <button className="rounded border px-2 py-1 text-xs" onClick={() => reviewVerifiedBadge(u._id, 'verify', true)}>Verify (Waive Fee)</button>
                        <button className="rounded border px-2 py-1 text-xs" onClick={() => reviewVerifiedBadge(u._id, 'reject', false)}>Reject</button>
                        <button className="rounded border px-2 py-1 text-xs" onClick={() => reviewVerifiedBadge(u._id, 'clear', false)}>Clear</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-4 overflow-x-auto">
            <h2 className="text-lg font-semibold mb-3">Manage Orders</h2>
            <input
              className="mb-3 w-full rounded border border-slate-200 px-3 py-2 text-sm"
              placeholder="Optional status note (e.g., handed to courier)"
              value={statusNote}
              onChange={(e) => setStatusNote(e.target.value)}
            />
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left border-b">
                  <th className="py-2 pr-3">Order</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Total</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Update</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o._id} className="border-b">
                    <td className="py-2 pr-3">#{o._id.slice(-6).toUpperCase()}</td>
                    <td className="py-2 pr-3">{o.user?.name || 'N/A'}</td>
                    <td className="py-2 pr-3">৳{Number(o.total || 0).toFixed(2)}</td>
                    <td className="py-2 pr-3">{o.status}</td>
                    <td className="py-2 pr-3">
                      <div className="flex gap-2">
                        {['confirmed', 'processing', 'shipped', 'delivered', 'cancelled'].map((status) => (
                          <button key={status} className="rounded border px-2 py-1 text-xs" onClick={() => updateOrderStatus(o._id, status)}>
                            {status}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-4 overflow-x-auto">
            <h2 className="text-lg font-semibold mb-3">Manage Users</h2>

            {/* ─── Admin Accounts Sub-section ─── */}
            <div className="mb-6">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-700">🔐 Admin Accounts</h3>
                <span className="rounded-full bg-purple-100 px-3 py-0.5 text-xs font-bold text-purple-700">
                  {users.filter(u => u.role === 'admin').length} admin{users.filter(u => u.role === 'admin').length !== 1 ? 's' : ''}
                </span>
              </div>

              {/* Create Admin Form */}
              <div className="mb-4 grid gap-3 rounded-lg border border-purple-100 bg-purple-50 p-3 md:grid-cols-2 lg:grid-cols-4">
                <input
                  className="rounded border border-slate-200 bg-white px-3 py-2 text-sm"
                  placeholder="Admin Name"
                  value={adminForm.name}
                  onChange={(e) => onAdminFormChange('name', e.target.value)}
                />
                <input
                  className="rounded border border-slate-200 bg-white px-3 py-2 text-sm"
                  placeholder="Admin Email"
                  type="email"
                  value={adminForm.email}
                  onChange={(e) => onAdminFormChange('email', e.target.value)}
                />
                <input
                  className="rounded border border-slate-200 bg-white px-3 py-2 text-sm"
                  placeholder="Admin Phone"
                  value={adminForm.phone}
                  onChange={(e) => onAdminFormChange('phone', e.target.value)}
                />
                <input
                  className="rounded border border-slate-200 bg-white px-3 py-2 text-sm"
                  placeholder="Password (min 6 chars)"
                  type="password"
                  value={adminForm.password}
                  onChange={(e) => onAdminFormChange('password', e.target.value)}
                />
                <div className="md:col-span-2 lg:col-span-4">
                  <button
                    className="rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-70"
                    onClick={createAdmin}
                    disabled={creatingAdmin}
                  >
                    {creatingAdmin ? 'Creating Admin...' : 'Create New Admin'}
                  </button>
                </div>
              </div>

              {/* Admin Users Table */}
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="text-left border-b bg-purple-50">
                    <th className="py-2 pr-3 pl-2">Name</th>
                    <th className="py-2 pr-3">Email</th>
                    <th className="py-2 pr-3">Phone</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {users.filter(u => u.role === 'admin').length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-4 text-center text-sm text-slate-400">
                        No admin accounts found. Create one above.
                      </td>
                    </tr>
                  ) : (
                    users.filter(u => u.role === 'admin').map((u) => (
                      <tr key={u._id} className="border-b hover:bg-purple-50">
                        <td className="py-2 pr-3 pl-2 font-medium">{u.name}</td>
                        <td className="py-2 pr-3">{u.email}</td>
                        <td className="py-2 pr-3">{u.phone || '—'}</td>
                        <td className="py-2 pr-3">
                          <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-bold text-purple-700 capitalize">{u.role}</span>
                        </td>
                        <td className="py-2 pr-3">
                          <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                            u.isBlocked ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'
                          }`}>
                            {u.isBlocked ? 'Blocked' : 'Active'}
                          </span>
                        </td>
                        <td className="py-2 pr-3">
                          <button
                            className={`rounded px-3 py-1 text-xs text-white ${
                              u.isBlocked ? 'bg-green-600 hover:bg-green-700' : 'bg-red-500 hover:bg-red-600'
                            }`}
                            onClick={() => toggleBlockUser(u._id, !u.isBlocked)}
                          >
                            {u.isBlocked ? 'Unblock' : 'Block'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* ─── All Other Users ─── */}
            <div className="border-t border-slate-100 pt-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-700">👥 Buyers & Sellers</h3>
                <span className="rounded-full bg-slate-100 px-3 py-0.5 text-xs font-bold text-slate-600">
                  {users.filter(u => u.role !== 'admin').length} user{users.filter(u => u.role !== 'admin').length !== 1 ? 's' : ''}
                </span>
              </div>
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">Email</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {users.filter(u => u.role !== 'admin').length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-sm text-slate-400">No users yet.</td>
                    </tr>
                  ) : (
                    users.filter(u => u.role !== 'admin').map((u) => (
                      <tr key={u._id} className="border-b">
                        <td className="py-2 pr-3">{u.name}</td>
                        <td className="py-2 pr-3">{u.email}</td>
                        <td className="py-2 pr-3 capitalize">{u.role}</td>
                        <td className="py-2 pr-3">{u.isBlocked ? 'Blocked' : 'Active'}</td>
                        <td className="py-2 pr-3">
                          <button className="rounded bg-black px-3 py-1 text-white text-xs" onClick={() => toggleBlockUser(u._id, !u.isBlocked)}>
                            {u.isBlocked ? 'Unblock' : 'Block'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      </main>
    </MarketplaceLayout>
  );
}

function StatCard({ label, value }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <p className="text-xs text-gray-500 uppercase tracking-wide">{label}</p>
      <p className="mt-1 text-xl font-bold">{value ?? 0}</p>
    </div>
  );
}

const ALL_STATUSES = ['pending', 'paid', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];
const STATUS_COLORS = {
  pending: 'bg-yellow-100 text-yellow-700', paid: 'bg-brand-100 text-brand-700',
  confirmed: 'bg-mango-100 text-mango-700', processing: 'bg-purple-100 text-purple-700',
  shipped: 'bg-cyan-100 text-cyan-700', delivered: 'bg-green-100 text-green-700',
  cancelled: 'bg-red-100 text-red-700',
  returned: 'bg-orange-100 text-orange-700'
};

function AdminOrderRow({ order: o, token, apiBase, onUpdate, onMsg }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(o.status || 'pending');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [tracking, setTracking] = useState({ courierService: o.tracking?.courierService || '', trackingId: o.tracking?.trackingId || '', trackingUrl: o.tracking?.trackingUrl || '' });
  const [savingTracking, setSavingTracking] = useState(false);

  const updateStatus = async () => {
    setSaving(true);
    try {
      const res = await fetch(`${apiBase}/orders/admin/${o._id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status, note })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed');
      onUpdate(data.order || { ...o, status });
      onMsg(`✅ Order ${String(o._id).slice(-6).toUpperCase()} → ${status}`);
      setNote('');
    } catch (err) { onMsg(err.message); }
    finally { setSaving(false); }
  };

  const saveTracking = async () => {
    setSavingTracking(true);
    try {
      const res = await fetch(`${apiBase}/orders/admin/${o._id}/tracking`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(tracking)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed');
      onMsg('✅ Tracking info saved');
    } catch (err) { onMsg(err.message); }
    finally { setSavingTracking(false); }
  };

  return (
    <div className="rounded-xl border border-gray-200 overflow-hidden text-sm">
      <button onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-gray-50">
        <div>
          <span className="font-mono text-xs text-gray-400">#{String(o._id).slice(-8).toUpperCase()}</span>
          <span className="ml-2 font-semibold">{o.guestCustomer?.name || 'User'}</span>
          <span className="ml-2 text-xs text-gray-400">{new Date(o.createdAt).toLocaleDateString()}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-bold text-mango-600">৳{Number(o.total || 0).toFixed(0)}</span>
          <FraudBadge fraudCheck={o.fraudCheck} />
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${STATUS_COLORS[o.status] || 'bg-gray-100'}`}>{o.status}</span>
          <span className="text-gray-400">{open ? '▲' : '▼'}</span>
        </div>
      </button>

      {open && (
        <div className="border-t border-gray-100 px-4 pb-4 pt-3 space-y-4">
          {/* Items */}
          <ul className="space-y-1 text-xs bg-gray-50 rounded-lg p-3">
            {(o.products || []).map((item, i) => (
              <li key={i} className="flex justify-between">
                <span>{item.name || `Product #${i + 1}`} × {item.quantity || 1}</span>
                <span>৳{(Number(item.price || 0) * Number(item.quantity || 1)).toFixed(0)}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-gray-500">📍 {o.shippingAddress?.fullAddress || 'No address'} · 💳 {o.paymentMethod}</p>

          {/* Fraud check (admin only — never shown to buyers) */}
          <FraudCheckDetail
            fraudCheck={o.fraudCheck}
            orderId={o._id}
            token={token}
            apiBase={apiBase}
            onUpdated={(fc) => onUpdate({ fraudCheck: fc })}
          />

          {/* Status update */}
          <div className="rounded-xl border border-brand-200 bg-brand-50 p-3">
            <p className="mb-2 text-xs font-bold text-brand-700">Update Status</p>
            <div className="flex flex-wrap gap-2">
              <select className="rounded border border-brand-200 bg-white px-2 py-1.5 text-sm"
                value={status} onChange={(e) => setStatus(e.target.value)}>
                {ALL_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <input className="flex-1 rounded border border-brand-200 bg-white px-2 py-1.5 text-sm"
                placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
              <button onClick={updateStatus} disabled={saving || status === o.status}
                className="rounded-lg bg-brand-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-brand-800 disabled:opacity-50">
                {saving ? '...' : 'Update'}
              </button>
            </div>
          </div>

          {/* Tracking */}
          <div className="rounded-xl border border-mango-100 bg-mango-50 p-3">
            <p className="mb-2 text-xs font-bold text-mango-700">Courier Tracking</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <input className="rounded border bg-white px-2 py-1.5 text-xs" placeholder="Service (e.g. Pathao)"
                value={tracking.courierService} onChange={(e) => setTracking((t) => ({ ...t, courierService: e.target.value }))} />
              <input className="rounded border bg-white px-2 py-1.5 text-xs font-mono" placeholder="Parcel ID"
                value={tracking.trackingId} onChange={(e) => setTracking((t) => ({ ...t, trackingId: e.target.value }))} />
              <input className="rounded border bg-white px-2 py-1.5 text-xs" placeholder="Tracking URL"
                value={tracking.trackingUrl} onChange={(e) => setTracking((t) => ({ ...t, trackingUrl: e.target.value }))} />
            </div>
            <button onClick={saveTracking} disabled={savingTracking}
              className="mt-2 rounded-lg bg-mango-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-mango-600 disabled:opacity-50">
              {savingTracking ? '...' : 'Save Tracking'}
            </button>
          </div>

          {/* Actions & Invoice */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100">
            <a
              href={`/invoice/${o._id}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-1.5 text-xs font-bold text-brand-700 hover:bg-brand-100 transition"
            >
              <span>📄</span>
              <span>View / Print Invoice</span>
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

function AdminReturnRow({ ret, onAction }) {
  const orderId = typeof ret.order === 'object' ? ret.order?._id : ret.order;
  const itemsTotal = (ret.items || []).reduce((sum, i) => sum + Number(i.price || 0) * Number(i.qty || 1), 0);
  const [rejectReason, setRejectReason] = useState('');
  const [showReject, setShowReject] = useState(false);
  const [showRefund, setShowRefund] = useState(false);
  const [refundForm, setRefundForm] = useState({ method: 'bKash', amount: itemsTotal.toFixed(2), transactionRef: '' });
  const [busy, setBusy] = useState(false);

  const run = async (action, body) => {
    setBusy(true);
    await onAction(ret._id, action, body);
    setBusy(false);
  };

  const statusColor = {
    requested: 'bg-yellow-100 text-yellow-800',
    approved: 'bg-brand-100 text-brand-700',
    rejected: 'bg-red-100 text-red-700',
    received: 'bg-cyan-100 text-cyan-700',
    refunded: 'bg-green-100 text-green-700'
  }[ret.status] || 'bg-slate-100 text-slate-600';

  return (
    <div className="rounded-xl border border-gray-200 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">
          Order <span className="font-mono text-xs text-brand-700">#{String(orderId || '').slice(-8).toUpperCase()}</span>
          {' · '}{ret.guestContact?.name || ret.buyer?.name || 'Buyer'}
          <span className="ml-2 text-xs font-normal text-slate-500">{ret.guestContact?.phone || ''}</span>
        </p>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${statusColor}`}>{ret.status}</span>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Reason: <strong>{ret.reason}</strong>{ret.condition ? ` · Condition: ${ret.condition}` : ''}
        {' · '}Requested {new Date(ret.requestedAt || ret.createdAt).toLocaleString()}
      </p>
      <ul className="mt-2 space-y-1 rounded-lg bg-slate-50 p-3 text-xs">
        {(ret.items || []).map((item, i) => (
          <li key={i} className="flex justify-between">
            <span>{item.name || item.product?.name || 'Product'} × {item.qty}</span>
            <span className="font-bold">৳{(Number(item.price || 0) * Number(item.qty || 1)).toFixed(0)}</span>
          </li>
        ))}
        <li className="flex justify-between border-t border-slate-200 pt-1 font-bold">
          <span>Returned items total</span><span>৳{itemsTotal.toFixed(2)}</span>
        </li>
      </ul>
      {ret.status === 'rejected' && ret.rejectReason && (
        <p className="mt-1 text-xs text-red-600">Rejected: {ret.rejectReason}</p>
      )}
      {ret.status === 'refunded' && ret.refund?.amount != null && (
        <p className="mt-1 text-xs text-green-700">Refunded ৳{Number(ret.refund.amount).toFixed(2)} via {ret.refund.method} · Ref: {ret.refund.transactionRef || '—'}</p>
      )}
      {ret.status === 'requested' && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button disabled={busy} onClick={() => run('approve')} className="rounded-lg bg-[#14532D] px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50">✅ Approve</button>
          <button disabled={busy} onClick={() => setShowReject((v) => !v)} className="rounded-lg border border-red-300 px-4 py-2 text-xs font-bold text-red-600 hover:bg-red-50">❌ Reject</button>
        </div>
      )}
      {ret.status === 'requested' && showReject && (
        <div className="mt-2 flex flex-wrap gap-2">
          <input className="flex-1 rounded border border-slate-300 px-3 py-2 text-xs" placeholder="Reject reason (required)" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
          <button disabled={busy || !rejectReason.trim()} onClick={() => run('reject', { rejectReason: rejectReason.trim() })} className="rounded-lg bg-red-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Confirm reject</button>
        </div>
      )}
      {ret.status === 'approved' && (
        <div className="mt-3">
          <button disabled={busy} onClick={() => setShowRefund((v) => !v)} className="rounded-lg bg-mango-500 px-4 py-2 text-xs font-bold text-white hover:bg-mango-600 disabled:opacity-50">💸 Record refund</button>
          {showRefund && (
            <div className="mt-2 grid gap-2 rounded-xl border border-mango-100 bg-mango-50 p-3 sm:grid-cols-3">
              <select className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs" value={refundForm.method} onChange={(e) => setRefundForm((f) => ({ ...f, method: e.target.value }))}>
                {['bKash', 'Nagad', 'bank', 'gateway'].map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <input className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs" type="number" min="0" step="0.01" title="Must equal the returned items total" value={refundForm.amount} onChange={(e) => setRefundForm((f) => ({ ...f, amount: e.target.value }))} />
              <input className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs" placeholder="Transaction ref (required)" value={refundForm.transactionRef} onChange={(e) => setRefundForm((f) => ({ ...f, transactionRef: e.target.value }))} />
              <p className="text-[11px] text-slate-500 sm:col-span-3">Amount must equal the returned items total (৳{itemsTotal.toFixed(2)}). For gateway-paid orders, refund in the gateway dashboard / SSLCommerz refund API first, then record the reference here.</p>
              <button disabled={busy || !refundForm.transactionRef.trim()} onClick={() => run('refund', { method: refundForm.method, amount: Number(refundForm.amount), transactionRef: refundForm.transactionRef.trim() })} className="rounded-lg bg-[#14532D] px-4 py-1.5 text-xs font-bold text-white disabled:opacity-50 sm:col-span-3">Save refund record</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AdminFlashReview({ appId, onReview }) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const handle = async (action) => {
    setSaving(true);
    await onReview(appId, action, note);
    setSaving(false);
  };

  return (
    <div className="mt-3 flex flex-wrap items-end gap-2">
      <textarea
        className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-2 text-xs"
        rows={2}
        placeholder="Optional note to seller..."
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="flex gap-2">
        <button
          onClick={() => handle('approve')}
          disabled={saving}
          className="rounded-lg bg-green-600 px-4 py-2 text-xs font-bold text-white hover:bg-green-700 disabled:opacity-60"
        >
          ✅ Approve
        </button>
        <button
          onClick={() => handle('reject')}
          disabled={saving}
          className="rounded-lg bg-red-500 px-4 py-2 text-xs font-bold text-white hover:bg-red-600 disabled:opacity-60"
        >
          ❌ Reject
        </button>
      </div>
    </div>
  );
}
