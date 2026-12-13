import {
  DEFAULT_LOCALE,
  isLocale,
  LOCALES,
  localePath,
  SITE_URL,
  type Locale,
  type Page,
} from './config/site';
import i18n from './i18n';

// react-dom/server's static-markup attribute serializer only lower-cases a
// fixed alias list (className, htmlFor, tabIndex, ...) and `hrefLang` is not
// on it, so JSX's `hrefLang` prop prerenders as the literal, invalid
// `hrefLang="sr"` attribute instead of `hreflang="sr"`. The client renderer
// masks this (DOM `setAttribute` lower-cases automatically), but prerendered
// static HTML is what search engines actually read, so this file uses the
// raw HTML attribute name below and extends the type to match — this keeps
// the value itself checked as a string, unlike an `any`/`as any` escape.
declare module 'react' {
  interface LinkHTMLAttributes<T> extends HTMLAttributes<T> {
    hreflang?: string;
  }
}

type PageKey = 'homepage' | 'partnersPage';

// Both pages nest title/description under `<page>.meta.*` (sibling of each
// page's own section copy). This is the one place a PageKey resolves to both
// its i18n key prefix AND its route path, so adding a page (or the og:url it
// needs) can't silently drift out of sync.
const PAGE_META: Record<PageKey, { keyPrefix: string; path: Page }> = {
  homepage: { keyPrefix: 'homepage.meta', path: '/' },
  partnersPage: { keyPrefix: 'partnersPage.meta', path: '/partneri' },
};

// og:locale wants an underscore region tag (Facebook's format), distinct
// from both the bare hreflang code and `htmlLang()`'s `sr-Latn` -- sr has no
// script variant in this list because OG doesn't distinguish script, only
// region.
const OG_LOCALE: Record<Locale, string> = {
  sr: 'sr_RS',
  en: 'en_GB',
  ru: 'ru_RU',
};

// Share image: brand lock-up + tagline on cream, generated from the master
// mark by the repo-root `scripts/generate-brand-assets.mjs` (`pnpm generate:og`).
const OG_IMAGE_PATH = '/og-image.png';
const OG_IMAGE_WIDTH = 1200;
const OG_IMAGE_HEIGHT = 630;

/**
 * Route `meta` export helper: title + description in the URL's language,
 * plus the matching OG/Twitter share tags (og:title/description mirror the
 * page's own title/description rather than separate copy -- one message per
 * page, not two to keep in sync).
 */
export function pageMeta(localeParam: string | undefined, page: PageKey) {
  const locale = isLocale(localeParam) ? localeParam : DEFAULT_LOCALE;
  const t = i18n.getFixedT(locale, 'website');
  const { keyPrefix, path } = PAGE_META[page];
  const title = t(`${keyPrefix}.title`);
  const description = t(`${keyPrefix}.description`);
  const url = SITE_URL + localePath(locale, path);
  const image = SITE_URL + OG_IMAGE_PATH;
  return [
    { title },
    { name: 'description', content: description },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:type', content: 'website' },
    { property: 'og:url', content: url },
    { property: 'og:site_name', content: 'Klopino' },
    { property: 'og:image', content: image },
    { property: 'og:image:width', content: String(OG_IMAGE_WIDTH) },
    { property: 'og:image:height', content: String(OG_IMAGE_HEIGHT) },
    { property: 'og:locale', content: OG_LOCALE[locale] },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description },
    { name: 'twitter:image', content: image },
  ];
}

/**
 * canonical + hreflang alternates for a page. React 19 hoists <link> into
 * <head>, so this renders from the page body.
 */
export function SeoLinks({ page, localeParam }: { page: Page; localeParam: string | undefined }) {
  const locale = isLocale(localeParam) ? localeParam : DEFAULT_LOCALE;
  return (
    <>
      <link rel="canonical" href={SITE_URL + localePath(locale, page)} />
      {LOCALES.map((l) => (
        <link key={l} rel="alternate" hreflang={l} href={SITE_URL + localePath(l, page)} />
      ))}
      <link
        rel="alternate"
        hreflang="x-default"
        href={SITE_URL + localePath(DEFAULT_LOCALE, page)}
      />
    </>
  );
}
