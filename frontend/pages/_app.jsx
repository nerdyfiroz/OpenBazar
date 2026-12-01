import '../styles/globals.css';
import Head from 'next/head';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { StoreProvider } from '../components/StoreProvider';

const ChatWidget = dynamic(() => import('../components/ChatWidget'), { ssr: false });
const InstallPrompt = dynamic(() => import('../components/InstallPrompt'), { ssr: false });

export default function MyApp({ Component, pageProps }) {
  const [showChat, setShowChat] = useState(false);

  // Defer loading chat widget so it doesn't compete with critical page JS.
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const win = window;
    const ric = win.requestIdleCallback;
    if (typeof ric === 'function') {
      const id = ric(() => setShowChat(true), { timeout: 2000 });
      return () => win.cancelIdleCallback?.(id);
    }

    const t = setTimeout(() => setShowChat(true), 1500);
    return () => clearTimeout(t);
  }, []);

  // Phase 4 — PWA: register the service worker (offline shell + cached
  // product images; API responses are never cached). Registration is
  // best-effort: if it fails (e.g. non-HTTPS preview), the site works
  // exactly as before. Push notifications are NOT configured — see
  // utils/push.js — and nothing here subscribes to them.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator)) return;
    // Skip in development: a dev service worker would serve stale builds.
    if (process.env.NODE_ENV !== 'production') return;
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Silent: the app works fully without the service worker.
    });
  }, []);

  return (
    <StoreProvider>
      <Head>
        <meta name="keywords" content="OpenBazar, online marketplace Bangladesh, e-commerce BD, electronics, fashion, beauty, grocery, cash on delivery Bangladesh" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta name="theme-color" content="#14532D" />
        <link rel="manifest" href="/manifest.json" />
        <link rel="icon" href="/api/favicon" type="image/svg+xml" sizes="any" />
        <link rel="icon" href="/api/logo" type="image/png" sizes="32x32" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
      </Head>
      <Component {...pageProps} />
      <InstallPrompt />
      {showChat && <ChatWidget />}
    </StoreProvider>
  );
}
