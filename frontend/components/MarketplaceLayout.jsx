import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useState } from 'react';
import { useStore } from './StoreProvider';
import SmartImage from './SmartImage';
import CartDrawer from './CartDrawer';
import { getApiBase } from '../utils/apiBase';
import { getLang, setLang, t } from '../utils/i18n';

const API_BASE = getApiBase();

export default function MarketplaceLayout({ children }) {
  const router = useRouter();
  const { cart, user, logout, openCartDrawer } = useStore();
  const [search, setSearch] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [lang, setLangState] = useState('en');

  useEffect(() => { setLangState(getLang()); }, []);

  const toggleLang = () => {
    const next = lang === 'bn' ? 'en' : 'bn';
    setLang(next);
    window.location.reload();
  };

  useEffect(() => {
    const timeout = setTimeout(async () => {
      if (!search.trim()) { setSuggestions([]); return; }
      try {
        const res = await fetch(`${API_BASE}/products/suggestions?q=${encodeURIComponent(search.trim())}`);
        if (!res.ok) return;
        setSuggestions(await res.json());
      } catch { setSuggestions([]); }
    }, 250);
    return () => clearTimeout(timeout);
  }, [search]);

  // Close menu on route change
  useEffect(() => { setMobileMenuOpen(false); }, [router.asPath]);

  const cartCount = useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart]);

  const submitSearch = (e) => {
    e.preventDefault();
    router.push(`/category?q=${encodeURIComponent(search)}`);
    setSuggestions([]);
    setSearch('');
  };

  const getDashboardHref = () => {
    if (!user) return '/login';
    if (user.role === 'admin') return '/admin/dashboard';
    if (user.role === 'seller') return '/seller/dashboard';
    return '/user/dashboard';
  };

  return (
    <div className="min-h-screen bg-paper pb-16 text-ink md:pb-0">
      {/* ── Header ── */}
      <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/95 backdrop-blur shadow-sm">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-3 py-3 md:px-6">
          {/* Logo */}
          <Link href="/" className="flex-shrink-0">
            <div className="relative h-10 w-28">
              <SmartImage
                src={process.env.NEXT_PUBLIC_BUILD_ID ? `/api/logo?v=${process.env.NEXT_PUBLIC_BUILD_ID}` : '/api/logo'}
                alt="OpenBazar"
                fill
                priority
                unoptimized
                sizes="112px"
                className="object-contain"
              />
            </div>
          </Link>

          {/* Search — hidden on very small mobile, shown from sm */}
          <form onSubmit={submitSearch} className="relative hidden flex-1 sm:block">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('search', lang)}
              className="w-full rounded-full border border-slate-200 px-4 py-2 text-sm outline-none ring-mango-500/30 transition focus:ring"
            />
            {search && (
              <button type="button" onClick={() => { setSearch(''); setSuggestions([]); }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">✕</button>
            )}
            {suggestions.length > 0 && (
              <div className="absolute mt-1 w-full rounded-xl border border-slate-200 bg-white shadow-xl z-50">
                {suggestions.map((item) => (
                  <button type="button" key={item._id}
                    onClick={() => { router.push(`/product/${item._id}`); setSuggestions([]); setSearch(''); }}
                    className="block w-full rounded-lg px-4 py-2.5 text-left text-sm hover:bg-mango-50">
                    🔍 {item.name}
                  </button>
                ))}
              </div>
            )}
          </form>

          {/* Desktop nav */}
          <nav className="ml-auto hidden items-center gap-2 text-sm md:flex md:gap-3">
            <button
              type="button"
              onClick={toggleLang}
              className="rounded-full border border-slate-200 px-3 py-1.5 font-bold text-brand-700 hover:bg-brand-50"
              title="Switch language / ভাষা বদলান"
            >
              {lang === 'bn' ? 'EN' : 'বাং'}
            </button>
            {!user ? (
              <Link href="/login" className="rounded-full border border-slate-200 px-3 py-1.5 font-semibold hover:bg-mango-50">{t('loginSignup', lang)}</Link>
            ) : (
              <>
                {user.role === 'user' && (
                  <Link href="/become-seller" className="rounded-full border border-slate-200 px-3 py-1.5 hover:bg-mango-50">{t('sell', lang)}</Link>
                )}
                <Link href={getDashboardHref()} className="rounded-full border border-slate-200 px-3 py-1.5 hover:bg-slate-100 max-w-[120px] truncate" title={user.name}>{user.name}</Link>
                <button onClick={() => { logout(); router.push('/'); }}
                  className="rounded-full bg-slate-900 px-3 py-1.5 text-white hover:bg-slate-700">{t('logout', lang)}</button>
              </>
            )}
            <button
              type="button"
              onClick={openCartDrawer}
              className="relative flex items-center gap-1.5 rounded-full bg-mango-500 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-mango-600"
            >
              <span>🛒</span>
              <span>{cartCount}</span>
            </button>
          </nav>

          {/* Mobile: lang toggle + cart + hamburger */}
          <div className="ml-auto flex items-center gap-2 md:hidden">
            <button
              type="button"
              onClick={toggleLang}
              className="rounded-full border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-brand-700 hover:bg-brand-50"
              title="Switch language / ভাষা বদলান"
            >
              {lang === 'bn' ? 'EN' : 'বাং'}
            </button>
            <button
              type="button"
              onClick={openCartDrawer}
              className="relative flex items-center gap-1 rounded-full bg-mango-500 px-3 py-1.5 text-xs font-bold text-white shadow-sm"
            >
              <span>🛒</span>
              <span>{cartCount}</span>
            </button>
            <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="rounded-lg border border-slate-200 p-2 hover:bg-slate-100">
              {mobileMenuOpen ? '✕' : '☰'}
            </button>
          </div>
        </div>

        {/* Mobile search bar */}
        <div className="border-t border-slate-100 px-3 pb-2 pt-1 sm:hidden">
          <form onSubmit={submitSearch} className="relative">
            <input value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder={t('searchShort', lang)}
              className="w-full rounded-full border border-slate-200 px-4 py-2 text-sm outline-none ring-mango-500/30 focus:ring" />
            {suggestions.length > 0 && (
              <div className="absolute mt-1 w-full rounded-xl border border-slate-200 bg-white shadow-xl z-50">
                {suggestions.map((item) => (
                  <button type="button" key={item._id}
                    onClick={() => { router.push(`/product/${item._id}`); setSuggestions([]); setSearch(''); }}
                    className="block w-full px-4 py-2.5 text-left text-sm hover:bg-mango-50">
                    🔍 {item.name}
                  </button>
                ))}
              </div>
            )}
          </form>
        </div>

        {/* Mobile slide-down menu */}
        {mobileMenuOpen && (
          <div className="border-t border-slate-100 bg-white px-4 py-3 md:hidden">
            <div className="flex flex-col gap-2 text-sm">
              <Link href="/category" className="py-1.5 font-medium hover:text-mango-600">{t('allProducts', lang)}</Link>
              <Link href="/category?sort=popular" className="py-1.5 font-medium hover:text-mango-600">🔥 {t('trending', lang)}</Link>
              <Link href="/category?sort=discount" className="py-1.5 font-medium hover:text-mango-600">⚡ {t('flashSale', lang)}</Link>
              <Link href="/track" className="py-1.5 font-medium hover:text-mango-600">📦 {t('trackOrder', lang)}</Link>
              <div className="my-1 border-t border-slate-100" />
              {!user ? (
                <>
                  <Link href="/login" className="rounded-lg bg-mango-500 py-2 text-center font-semibold text-white">{t('loginRegister', lang)}</Link>
                  <Link href="/become-seller" className="rounded-lg border border-slate-200 py-2 text-center font-semibold">{t('becomeSeller', lang)}</Link>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 py-1">
                    <span className="font-semibold text-slate-700">{user.name}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs uppercase text-slate-600">{user.role}</span>
                  </div>
                  <Link href={getDashboardHref()} className="rounded-lg border border-slate-200 py-2 text-center font-semibold">{t('myDashboard', lang)}</Link>
                  {user.role === 'user' && (
                    <Link href="/become-seller" className="rounded-lg border border-slate-200 py-2 text-center font-semibold text-mango-600">{t('becomeSeller', lang)}</Link>
                  )}
                  <button onClick={() => { logout(); router.push('/'); }}
                    className="rounded-lg bg-slate-900 py-2 font-semibold text-white">{t('logout', lang)}</button>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main>{children}</main>

      <footer className="mt-16 border-t border-slate-200 bg-white">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 md:grid-cols-4 md:px-6">
          <div>
            <h3 className="text-lg font-bold text-brand-700">OpenBazar</h3>
            <p className="mt-2 text-sm text-slate-600">{t('footerTagline', lang)}</p>
            <p className="mt-2 text-sm font-semibold text-mango-600">
              <a href="mailto:support@open-bazar.me">support@open-bazar.me</a>
            </p>
            <p className="mt-3 text-xs text-slate-400">📍 Dhaka, Bangladesh</p>
          </div>
          <FooterColumn title={t('company', lang)} links={[[t('about', lang), '/about'], [t('contactUs', lang), '/contact'], [t('terms', lang), '/terms'], [t('privacy', lang), '/privacy-policy']]} />
          <FooterColumn title={t('customerCare', lang)} links={[[t('myOrders', lang), '/user/orders'], [t('wishlist', lang), '/user/dashboard'], [t('trackOrder', lang), '/track'], [t('checkout', lang), '/checkout']]} />
          <div>
            <h4 className="mb-2 font-semibold text-brand-700">{t('followUs', lang)}</h4>
            <div className="flex gap-3 text-xl">
              <a href="#" className="hover:opacity-70">📘</a>
              <a href="#" className="hover:opacity-70">📸</a>
              <a href="#" className="hover:opacity-70">▶️</a>
              <a href="#" className="hover:opacity-70">🎵</a>
            </div>
            <p className="mt-4 text-xs text-slate-400">© 2026 OpenBazar. All rights reserved.</p>
          </div>
        </div>
      </footer>

      {/* ── Mobile bottom nav ── */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 border-t border-slate-200 bg-white md:hidden">
        <div className="grid grid-cols-4 text-center">
          <Link href="/" className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-slate-600 hover:text-mango-600">
            <span className="text-base leading-none">🏠</span>
            <span>{t('home', lang)}</span>
          </Link>
          <Link href="/category" className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-slate-600 hover:text-mango-600">
            <span className="text-base leading-none">🗂️</span>
            <span>{t('categories', lang)}</span>
          </Link>
          <button type="button" onClick={openCartDrawer} className="relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-slate-600 hover:text-mango-600">
            <span className="text-base leading-none">🛒</span>
            <span>{t('cart', lang)}{cartCount > 0 ? ` (${cartCount})` : ''}</span>
          </button>
          <Link href={getDashboardHref()} className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-slate-600 hover:text-mango-600">
            <span className="text-base leading-none">👤</span>
            <span>{t('account', lang)}</span>
          </Link>
        </div>
      </nav>
      <CartDrawer />
    </div>
  );
}

function FooterColumn({ title, links }) {
  return (
    <div>
      <h4 className="mb-2 font-semibold text-brand-700">{title}</h4>
      <ul className="space-y-1 text-sm text-slate-600">
        {links.map(([label, href]) => (
          <li key={label}><Link href={href} className="hover:text-mango-600">{label}</Link></li>
        ))}
      </ul>
    </div>
  );
}
