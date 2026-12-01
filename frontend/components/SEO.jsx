import Head from 'next/head';

const SITE_NAME = process.env.NEXT_PUBLIC_SITE_NAME || 'OpenBazar';
const SITE_URL = (process.env.NEXT_PUBLIC_FRONTEND_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://open-bazar.me').replace(/\/$/, '');

function toAbsoluteUrl(url) {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  const path = url.startsWith('/') ? url : `/${url}`;
  return `${SITE_URL}${path}`;
}

/**
 * SEO — Comprehensive meta tags for OpenBazar
 *
 * Props:
 *   title           – page-specific title (will be suffixed with | OpenBazar)
 *   description     – meta description (160 chars ideal)
 *   canonical       – canonical URL (relative or absolute)
 *   image           – OG/Twitter image URL
 *   type            – OG type: 'website' | 'product' | 'article'
 *   noindex         – if true, sends noindex,follow
 *   jsonLd          – JSON-LD object or array (structured data)
 *   noDefaultImage  – if true, no og:image / twitter:image is emitted when
 *                     no image is supplied (product pages: never fall back
 *                     to the logo — a product without a photo gets no image
 *                     tag rather than a misleading brand image)
 *   keywords        – comma-separated keyword string
 *   publishedTime   – ISO date string for articles
 *   modifiedTime    – ISO date string for articles
 *   author          – author name string
 *   locale          – hreflang locale (default: en_BD)
 */
export default function SEO({
  title,
  description,
  canonical,
  image,
  type = 'website',
  noindex = false,
  jsonLd,
  noDefaultImage = false,
  keywords,
  publishedTime,
  modifiedTime,
  author,
  locale = 'en_BD',
}) {
  const fullTitle = title ? `${title} | ${SITE_NAME}` : `${SITE_NAME} — Online Marketplace in Bangladesh`;
  const canon = canonical ? toAbsoluteUrl(canonical) : SITE_URL;
  // Default OG image is a real 1200x630 file (frontend/public/og-image.jpg,
  // built from the repo's banner.png logo). The old default, /api/logo,
  // is a 1536x1024 PNG, so the og:image:width/height 1200x630 tags that
  // were emitted for it were false. Width/height are now emitted ONLY
  // for the default image; a custom image (e.g. a product photo) gets
  // no dimension tags rather than a guessed size.
  const isDefaultImage = !image && !noDefaultImage;
  const ogImage = image ? toAbsoluteUrl(image) : (noDefaultImage ? '' : toAbsoluteUrl('/og-image.jpg'));

  const metaDescription = description
    || 'Shop electronics, fashion, beauty, home & groceries from sellers on OpenBazar. Cash on Delivery, bKash, Nagad & Rocket, with delivery across Bangladesh.';

  const metaKeywords = keywords
    || 'OpenBazar, online marketplace Bangladesh, e-commerce BD, electronics Bangladesh, fashion BD, grocery delivery Bangladesh, cash on delivery Bangladesh';

  // Normalize JSON-LD to always be an array for multi-schema support
  const jsonLdArray = jsonLd
    ? (Array.isArray(jsonLd) ? jsonLd : [jsonLd])
    : null;

  return (
    <Head>
      {/* ── Primary meta ── */}
      <title>{fullTitle}</title>
      <meta name="description" content={metaDescription} />
      <meta name="keywords" content={metaKeywords} />
      <meta name="author" content={author || SITE_NAME} />
      <meta name="copyright" content={`© ${new Date().getFullYear()} ${SITE_NAME}`} />
      <meta name="rating" content="General" />
      <meta name="revisit-after" content="3 days" />

      {/* ── Canonical & robots ── */}
      <link rel="canonical" href={canon} />
      <meta
        name="robots"
        content={noindex ? 'noindex,follow' : 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1'}
      />

      {/* ── Hreflang ──
        Phase 2: the BN hreflang alternate was REMOVED. The header EN/বাং
        switcher only flips localStorage ('ob_lang') and reloads the SAME
        URL — it produces no real Bangla URL (/bn/… or ?lang=bn), so
        claiming a 'bn' alternate (and a bn_BD OG locale alternate) was
        false. Only en-BD / x-default are claimed now. */}
      <link rel="alternate" hrefLang="en-BD" href={canon} />
      <link rel="alternate" hrefLang="x-default" href={SITE_URL} />

      {/* ── Open Graph ── */}
      <meta property="og:site_name" content={SITE_NAME} />
      <meta property="og:locale" content={locale} />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={metaDescription} />
      <meta property="og:type" content={type} />
      <meta property="og:url" content={canon} />
      {ogImage && (
        <>
          <meta property="og:image" content={ogImage} />
          {isDefaultImage && <meta property="og:image:width" content="1200" />}
          {isDefaultImage && <meta property="og:image:height" content="630" />}
          <meta property="og:image:alt" content={`${SITE_NAME} — ${title || 'Online Marketplace Bangladesh'}`} />
        </>
      )}

      {/* Article-specific OG */}
      {publishedTime && <meta property="article:published_time" content={publishedTime} />}
      {modifiedTime && <meta property="article:modified_time" content={modifiedTime} />}

      {/* ── Site verification (add real values here once Firoz has them) ──
        Google Search Console:  <meta name="google-site-verification" content="PASTE_REAL_CODE" />
        Bing Webmaster Tools:   <meta name="msvalidate.01" content="PASTE_REAL_CODE" />
        Facebook domain verify: <meta name="facebook-domain-verification" content="PASTE_REAL_CODE" />
        Do NOT invent a code — a wrong/placeholder code fails verification
        and can look like a hijack attempt. Add each line only after the
        matching property is created in that platform's console. */}

      {/* ── Twitter Card ──
        No twitter:site / twitter:creator: no verified OpenBazar X/Twitter
        handle exists in the repo or footer. Add them only once a real
        handle is confirmed; an invented @OpenBazarBD would be false. */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={metaDescription} />
      {ogImage && <meta name="twitter:image" content={ogImage} />}
      {ogImage && <meta name="twitter:image:alt" content={`${SITE_NAME} — ${title || 'Online Marketplace Bangladesh'}`} />}

      {/* ── JSON-LD Structured Data ── */}
      {jsonLdArray && jsonLdArray.map((schema, i) => (
        <script
          key={i}
          type="application/ld+json"
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
        />
      ))}
    </Head>
  );
}
