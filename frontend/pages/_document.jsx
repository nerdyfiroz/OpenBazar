import { Html, Head, Main, NextScript } from 'next/document';

const SITE_URL = (process.env.NEXT_PUBLIC_FRONTEND_URL || 'https://open-bazar.me').replace(/\/$/, '');

export default function Document() {
  return (
    <Html lang="en-BD" dir="ltr">
      <Head>
        <meta charSet="utf-8" />
        {/* Viewport: required for mobile-first indexing. Next.js does not
          emit this for the pages router, so it is set here explicitly. */}
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />

        {/* ── Theme color (browser tab / mobile toolbar) ── */}
        <meta name="theme-color" content="#14532d" />
        <meta name="msapplication-TileColor" content="#14532d" />

        {/* ── Hind Siliguri — Bangla + English, one font for the whole store ── */}
        <link rel="preconnect" href="https://fonts.googleapis.com" crossOrigin="" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />

        {/* ── Geo targeting for Bangladesh ── */}
        <meta name="geo.region" content="BD" />
        <meta name="geo.placename" content="Dhaka, Bangladesh" />
        <meta name="geo.position" content="23.6850;90.3563" />
        <meta name="ICBM" content="23.6850, 90.3563" />

        {/* ── Language targeting ── */}
        <meta httpEquiv="content-language" content="en-BD, bn-BD" />

        {/* ── PWA manifest & icons ── */}
        <link rel="manifest" href="/manifest.json" />
        <link rel="icon" href="/api/favicon" type="image/svg+xml" sizes="any" />
        <link rel="icon" href="/api/logo" type="image/png" sizes="32x32" />
        <link rel="apple-touch-icon" href="/api/logo" />

        {/* ── Performance: preconnect to common origins ── */}
        <link rel="preconnect" href="https://images.unsplash.com" crossOrigin="" />
        <link rel="dns-prefetch" href="https://images.unsplash.com" />
        <link rel="preconnect" href="https://res.cloudinary.com" crossOrigin="" />
        <link rel="dns-prefetch" href="https://res.cloudinary.com" />

        {/* ── Global Organization JSON-LD (present on every page) ── */}
        <script
          type="application/ld+json"
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'Organization',
              name: 'OpenBazar',
              alternateName: 'OpenBazar Bangladesh',
              url: SITE_URL,
              // Static logo file (copy of the repo's banner.png). /api/logo
              // serves new-logo.png (1536x1024, dark neon) — kept for the
              // header/favicon; the Organization logo uses the clean banner.
              logo: `${SITE_URL}/logo.png`,
              // NOTE: no sameAs — no verified OpenBazar Facebook/X/Instagram
              // account exists in the repo or footer. Add sameAs entries
              // only for social profiles that really exist; the previous
              // facebook.com/OpenBazarBD and twitter.com/OpenBazarBD
              // links were invented and have been removed.
              contactPoint: {
                '@type': 'ContactPoint',
                contactType: 'Customer Support',
                email: 'support@open-bazar.me',
                availableLanguage: ['English', 'Bengali'],
                areaServed: 'BD',
              },
              address: {
                '@type': 'PostalAddress',
                addressLocality: 'Dhaka',
                addressCountry: 'BD',
              },
            }),
          }}
        />

        {/* ── Global WebSite JSON-LD with Sitelinks Searchbox ── */}
        <script
          type="application/ld+json"
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'WebSite',
              name: 'OpenBazar',
              url: SITE_URL,
              inLanguage: ['en-BD', 'bn'],
              potentialAction: {
                '@type': 'SearchAction',
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: `${SITE_URL}/category?q={search_term_string}`,
                },
                'query-input': 'required name=search_term_string',
              },
            }),
          }}
        />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
