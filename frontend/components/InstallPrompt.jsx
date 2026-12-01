import { useEffect, useState } from 'react';
import { pushStatusText } from '../utils/push';

// Install prompt for the OpenBazar PWA. Listens for the browser's
// beforeinstallprompt event and shows a small, dismissible banner.
// Push notifications are NOT claimed here — see utils/push.js: push is
// not configured, and the banner says so plainly.
export default function InstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (window.matchMedia('(display-mode: standalone)').matches) setInstalled(true);
      if (localStorage.getItem('ob_install_dismissed') === '1') setDismissed(true);
    } catch { /* ignore */ }

    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed || dismissed || !deferredPrompt) return null;

  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem('ob_install_dismissed', '1'); } catch { /* ignore */ }
  };

  const install = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    try {
      await deferredPrompt.userChoice;
    } catch { /* ignore */ }
    setDeferredPrompt(null);
  };

  return (
    <div
      role="dialog"
      aria-label="Install OpenBazar app"
      style={{
        position: 'fixed', left: 12, right: 12, bottom: 12, zIndex: 60,
        maxWidth: 480, margin: '0 auto',
        background: '#14532D', color: '#fff', borderRadius: 16,
        padding: '14px 16px', boxShadow: '0 8px 32px rgba(0,0,0,0.25)',
        display: 'flex', gap: 12, alignItems: 'center',
      }}
    >
      <span style={{ fontSize: 22 }}>🛍️</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 13.5, fontWeight: 800 }}>Install OpenBazar app</p>
        <p style={{ margin: '2px 0 0', fontSize: 11.5, color: 'rgba(255,255,255,0.75)', lineHeight: 1.5 }}>
          Add to your home screen for faster shopping. {pushStatusText()}
        </p>
      </div>
      <button
        type="button"
        onClick={install}
        style={{
          background: '#EA580C', color: '#fff', border: 'none', borderRadius: 10,
          padding: '8px 14px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap',
        }}
      >
        Install
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss install prompt"
        style={{
          background: 'transparent', color: 'rgba(255,255,255,0.7)', border: 'none',
          fontSize: 16, cursor: 'pointer', padding: 4, lineHeight: 1,
        }}
      >
        ✕
      </button>
    </div>
  );
}
