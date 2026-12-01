import { useEffect, useState } from 'react';
import MarketplaceLayout from '../components/MarketplaceLayout';
import SEO from '../components/SEO';
import { getApiBase } from '../utils/apiBase';
import { getLang, t } from '../utils/i18n';

const API_BASE = getApiBase();

export default function Contact() {
  const [form, setForm] = useState({ name: '', email: '', subject: 'support', message: '' });
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const [sending, setSending] = useState(false);
  const [lang, setLangState] = useState('en');
  useEffect(() => { setLangState(getLang()); }, []);

  // Phase 2: real POST to /api/contact. Success is shown ONLY when the
  // API returns success (2xx); any failure shows a real failure state.
  // The previous mock setTimeout success is gone.
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    setIsError(false);
    setStatus(t('sending', lang));
    try {
      const res = await fetch(`${API_BASE}/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          subject: form.subject,
          message: form.message.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
      setIsError(false);
      setStatus(t('messageSent', lang));
      setForm({ name: '', email: '', subject: 'support', message: '' });
    } catch (err) {
      setIsError(true);
      setStatus(err.message && !String(err.message).startsWith('Request failed')
        ? `${t('messageFailed', lang)} (${err.message})`
        : t('messageFailed', lang));
    } finally {
      setSending(false);
    }
  };

  return (
    <MarketplaceLayout>
      <SEO
        title={t('contactTitle', lang)}
        description="Contact OpenBazar support for order help, seller assistance, partnerships, and general inquiries."
        canonical="/contact"
      />
      <div className="mx-auto max-w-5xl px-4 py-12 md:px-6">
        <div className="text-center">
          <h1 className="text-4xl font-black text-slate-800">{t('contactTitle', lang)}</h1>
          <p className="mt-4 text-lg text-slate-600">
            {t('contactIntro', lang)}
          </p>
        </div>

        <div className="mt-12 grid gap-8 md:grid-cols-2">
          {/* Contact Info */}
          <div className="flex flex-col justify-center space-y-8 rounded-3xl bg-slate-50 p-8">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-widest text-slate-400">{t('directEmail', lang)}</h3>
              <p className="mt-2 text-xl font-bold text-mango-600">
                <a href="mailto:support@open-bazar.me">support@open-bazar.me</a>
              </p>
              <p className="mt-1 text-sm text-slate-500">Fastest response for order issues and technical support.</p>
            </div>

            <div>
              <h3 className="text-sm font-bold uppercase tracking-widest text-slate-400">{t('corporateOffice', lang)}</h3>
              <p className="mt-2 text-lg font-semibold text-slate-800">OpenBazar HQ</p>
              <p className="text-slate-600">Dhaka, Bangladesh</p>
            </div>

            <div>
              <h3 className="text-sm font-bold uppercase tracking-widest text-slate-400">{t('businessHours', lang)}</h3>
              <p className="mt-2 text-lg font-semibold text-slate-800">24/7 Support Available</p>
            </div>
          </div>

          {/* Contact Form */}
          <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
            <h2 className="text-2xl font-bold">{t('sendUsMessage', lang)}</h2>
            {status && (
              <div className={`mt-4 rounded-lg p-3 text-sm font-semibold ${isError ? 'bg-red-100 text-red-700' : status === t('sending', lang) ? 'bg-slate-100 text-slate-700' : 'bg-green-100 text-green-700'}`}>
                {status}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label className="mb-1 block text-sm font-semibold text-slate-700">{t('name', lang)}</label>
                <input required className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your full name" />
              </div>

              <div>
                <label className="mb-1 block text-sm font-semibold text-slate-700">{t('email', lang)}</label>
                <input required type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" />
              </div>

              <div>
                <label className="mb-1 block text-sm font-semibold text-slate-700">{t('reasonForContact', lang)}</label>
                <select className="input" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })}>
                  <option value="support">Customer Support & Returns</option>
                  <option value="promotion">Promotion & Partnership</option>
                  <option value="seller">Seller Assistance</option>
                  <option value="other">Other Inquiries</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-semibold text-slate-700">{t('message', lang)}</label>
                <textarea required className="input min-h-[120px]" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="How can we help you?" />
              </div>

              <button type="submit" disabled={sending} className="w-full rounded-xl bg-mango-500 px-4 py-3 font-bold text-white transition hover:bg-mango-600 disabled:opacity-50">
                {sending ? t('sending', lang) : t('sendMessage', lang)}
              </button>
            </form>
          </div>
        </div>
      </div>
    </MarketplaceLayout>
  );
}
