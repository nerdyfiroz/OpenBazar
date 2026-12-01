import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { getApiBase } from '../utils/apiBase';

const StoreContext = createContext(null);
const API_BASE = getApiBase();

export function StoreProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState('');
  const [cart, setCart] = useState([]);
  const [wishlist, setWishlist] = useState([]);
  // Phase 4 — applied vouchers: at most 1 platform + 1 seller voucher
  // per order. `coupon` (legacy, single) is kept in sync as the first
  // voucher so existing consumers (cart, checkout) keep working.
  const [coupons, setCoupons] = useState([]);
  const [coupon, setCoupon] = useState(null);

  const buildCartKey = (item) => {
    const id = item?._id || '';
    const w = item?.selectedWeight || '';
    const c = item?.selectedColor || '';
    const s = item?.selectedSize || '';
    return [id, w, c, s].map((x) => String(x || '').trim()).join('|');
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;

    try {
      const savedUser = localStorage.getItem('ob_user');
      const savedToken = localStorage.getItem('ob_token') || localStorage.getItem('token');
      const savedCart = localStorage.getItem('ob_cart');
      const savedWishlist = localStorage.getItem('ob_wishlist');
      const savedCoupon = localStorage.getItem('ob_coupon');
      const savedCoupons = localStorage.getItem('ob_coupons');

      if (savedUser) setUser(JSON.parse(savedUser));
      if (savedToken) setToken(savedToken);
      if (savedCart) {
        const parsed = JSON.parse(savedCart);
        const migrated = Array.isArray(parsed)
          ? parsed.map((item) => ({
              ...item,
              cartKey: item.cartKey || buildCartKey(item)
            }))
          : [];
        setCart(migrated);
      }
      if (savedWishlist) {
        const parsedWishlist = JSON.parse(savedWishlist);
        setWishlist(Array.isArray(parsedWishlist) ? parsedWishlist : []);
      }
      if (savedCoupons) {
        try {
          const parsed = JSON.parse(savedCoupons);
          if (Array.isArray(parsed) && parsed.length) {
            setCoupons(parsed);
            setCoupon(parsed[0]);
          } else if (savedCoupon) setCoupon(JSON.parse(savedCoupon));
        } catch { if (savedCoupon) setCoupon(JSON.parse(savedCoupon)); }
      } else if (savedCoupon) setCoupon(JSON.parse(savedCoupon));
    } catch {
      // ignore storage parsing error
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    localStorage.setItem('ob_cart', JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    localStorage.setItem('ob_wishlist', JSON.stringify(wishlist));
  }, [wishlist]);

  useEffect(() => {
    if (!token) return;

    const syncWishlist = async () => {
      try {
        const localWishlistRaw = typeof window !== 'undefined' ? localStorage.getItem('ob_wishlist') : '[]';
        const localWishlist = JSON.parse(localWishlistRaw || '[]');

        await Promise.all(
          localWishlist.map((item) => fetch(`${API_BASE}/auth/wishlist/${item._id}`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` }
          }))
        );

        const res = await fetch(`${API_BASE}/auth/wishlist`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!res.ok) return;
        const data = await res.json();
        setWishlist(Array.isArray(data) ? data : []);
      } catch {
        // silent fallback
      }
    };

    syncWishlist();
  }, [token]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (coupons.length) localStorage.setItem('ob_coupons', JSON.stringify(coupons));
      else localStorage.removeItem('ob_coupons');
    }
    if (typeof window === 'undefined') return;
    if (coupon) localStorage.setItem('ob_coupon', JSON.stringify(coupon));
    else localStorage.removeItem('ob_coupon');
  }, [coupons, coupon]);

  const login = ({ nextUser, nextToken }) => {
    setUser(nextUser);
    setToken(nextToken);
    if (typeof window !== 'undefined') {
      localStorage.setItem('ob_user', JSON.stringify(nextUser));
      localStorage.setItem('ob_token', nextToken);
      localStorage.setItem('token', nextToken);
    }
  };

  const logout = () => {
    setUser(null);
    setToken('');
    // Phase 2: do NOT clear the cart on logout. The guest cart (ob_cart)
    // persists across logout so a signed-out shopper keeps their items.
    // Only the account session, wishlist sync state and coupon are cleared.
    setWishlist([]);
    setCoupon(null);
    setCoupons([]);
    if (typeof window !== 'undefined') {
      localStorage.removeItem('ob_user');
      localStorage.removeItem('ob_token');
      localStorage.removeItem('token');
      localStorage.removeItem('ob_coupon');
      localStorage.removeItem('ob_coupons');
    }
  };

  const clearCart = () => {
    setCart([]);
    if (typeof window !== 'undefined') {
      localStorage.removeItem('ob_cart');
    }
  };

  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);

  const addToCart = (product, quantity = 1, openDrawer = true) => {
    setCart((prev) => {
      const nextItem = {
        ...product,
        cartKey: product.cartKey || buildCartKey(product)
      };

      const existing = prev.find((item) => (item.cartKey || buildCartKey(item)) === nextItem.cartKey);
      if (existing) {
        return prev.map((item) => (
          (item.cartKey || buildCartKey(item)) === nextItem.cartKey
            ? { ...item, cartKey: nextItem.cartKey, quantity: Number(item.quantity || 0) + Number(quantity || 0) }
            : item
        ));
      }

      // Phase 4 — price through the sale-window helper: an expired
      // sale never lands in the cart at the sale price.
      const { effectivePriceOf } = require('../utils/price');
      const effectivePrice = nextItem.unitPrice ?? effectivePriceOf(nextItem);
      return [...prev, { ...nextItem, unitPrice: effectivePrice, quantity }];
    });

    if (openDrawer) {
      setCartDrawerOpen(true);
    }
  };

  const updateQuantity = (idOrKey, quantity) => {
    if (quantity === '') {
      setCart((prev) => prev.map((item) => (
        (item.cartKey || buildCartKey(item)) === idOrKey || item._id === idOrKey
          ? { ...item, cartKey: item.cartKey || buildCartKey(item), quantity: '' }
          : item
      )));
      return;
    }

    if (quantity <= 0) {
      setCart((prev) => prev.filter((item) => {
        const key = item.cartKey || buildCartKey(item);
        return key !== idOrKey && item._id !== idOrKey;
      }));
      return;
    }

    setCart((prev) => prev.map((item) => (
      (item.cartKey || buildCartKey(item)) === idOrKey || item._id === idOrKey
        ? { ...item, cartKey: item.cartKey || buildCartKey(item), quantity }
        : item
    )));
  };

  const removeFromCart = (idOrKey) => {
    setCart((prev) => prev.filter((item) => {
      const key = item.cartKey || buildCartKey(item);
      return key !== idOrKey && item._id !== idOrKey;
    }));
  };

  const toggleWishlist = (product) => {
    const found = wishlist.some((item) => item._id === product._id);

    if (token) {
      const method = found ? 'DELETE' : 'POST';
      fetch(`${API_BASE}/auth/wishlist/${product._id}`, {
        method,
        headers: { Authorization: `Bearer ${token}` }
      })
        .then((res) => res.json())
        .then((data) => {
          if (Array.isArray(data.wishlist)) {
            setWishlist(data.wishlist);
          }
        })
        .catch(() => {});
      return;
    }

    setWishlist((prev) => {
      const exists = prev.some((item) => item._id === product._id);
      if (exists) return prev.filter((item) => item._id !== product._id);
      return [...prev, product];
    });
  };

  // Phase 4 — apply one voucher code. The server validates the whole
  // set (existing + new) so the 1 platform + 1 seller rule and the
  // seller scope are enforced before anything is stored. The server
  // re-validates everything again at order time — this is a preview.
  const applyCoupon = async (code, totalItems = 0) => {
    const normalized = code.toUpperCase().trim();
    if (!normalized) return { ok: false, message: 'Coupon code is required' };

    // totalItems passed in from the caller so we always get the live cart quantity
    const itemCount = totalItems || cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    const codes = [...new Set([...coupons.map((c) => c.code), normalized])];

    try {
      const res = await fetch(`${API_BASE}/coupons/validate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          codes,
          subtotal,
          totalItems: itemCount,
          // The server loads these products itself to compute a seller
          // voucher's eligible subtotal — no client prices are trusted.
          items: cart.map((item) => ({ product: item._id, quantity: item.quantity }))
        })
      });

      const data = await res.json();
      if (!res.ok || !data?.ok) {
        return { ok: false, message: data?.message || 'Invalid coupon code' };
      }

      const nextCoupons = (data.coupons || []).map((c) => ({
        code: c.code,
        type: c.type,
        value: c.value,
        maxDiscount: c.maxDiscount,
        minOrderAmount: c.minOrderAmount,
        kind: c.kind || 'platform',
        seller: c.seller || null,
        collectible: Boolean(c.collectible)
      }));

      setCoupons(nextCoupons);
      setCoupon(nextCoupons[0] || null);
      return { ok: true, message: `${normalized} applied` };
    } catch {
      return { ok: false, message: 'Failed to validate coupon. Try again.' };
    }
  };

  const clearCouponCode = (code) => {
    const next = coupons.filter((c) => c.code !== code);
    setCoupons(next);
    setCoupon(next[0] || null);
  };

  const subtotal = useMemo(() => cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0), [cart]);

  // Phase 4 — discount across all applied vouchers. A seller voucher
  // discounts ONLY its own seller's items in the cart; a platform
  // voucher discounts the whole subtotal. Capped at the subtotal.
  const couponDiscount = useMemo(() => {
    const list = coupons.length ? coupons : (coupon ? [coupon] : []);
    if (!list.length) return 0;
    let total = 0;
    for (const c of list) {
      const eligible = (c.kind || 'platform') === 'seller' && c.seller
        ? cart.reduce((sum, item) => (
            String(item.seller?._id || item.seller || '') === String(c.seller)
              ? sum + Number(item.unitPrice || 0) * Number(item.quantity || 0)
              : sum
          ), 0)
        : subtotal;
      if (eligible <= 0) continue;
      if (c.type === 'percentage') {
        const raw = (eligible * Number(c.value || 0)) / 100;
        total += (c.maxDiscount !== null && c.maxDiscount !== undefined)
          ? Math.min(raw, Number(c.maxDiscount || 0), eligible)
          : Math.min(raw, eligible);
      } else if (c.type === 'fixed') {
        total += Math.min(Number(c.value || 0), eligible);
      }
    }
    return Math.min(total, subtotal);
  }, [coupons, coupon, subtotal, cart]);

  const value = {
    user,
    token,
    cart,
    wishlist,
    coupon,
    coupons,
    subtotal,
    couponDiscount,
    cartDrawerOpen,
    openCartDrawer: () => setCartDrawerOpen(true),
    closeCartDrawer: () => setCartDrawerOpen(false),
    setCartDrawerOpen,
    login,
    logout,
    addToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    toggleWishlist,
    applyCoupon,
    clearCouponCode,
    clearCoupon: () => { setCoupon(null); setCoupons([]); }
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
