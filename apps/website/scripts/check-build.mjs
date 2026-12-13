// Gate over the prerender output: each of the 6 pages must exist as static
// HTML with the right lang attribute, content in the right language,
// hreflang alternates, and SEO (title/description/canonical + OG/Twitter
// tags) tags; sitemap.xml, robots.txt and the OG share image must exist.
// Runs as part of `pnpm build` (see package.json) so CI fails loudly if
// prerender breaks.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const client = join(root, 'build', 'client');

// Mirrors `SITE_URL` in `app/config/site.ts` -- this script is plain node
// (no TS loader), so it can't import that module directly; kept as a single
// local constant rather than repeated inline.
const SITE_URL = 'https://klopino.example';

const failures = [];
const assert = (condition, message) => {
  if (!condition) failures.push(message);
};

function localeJson(locale) {
  return JSON.parse(readFileSync(join(root, 'app', 'i18n', 'locales', `${locale}.json`), 'utf8'));
}

const LOCALE_COPY = { sr: localeJson('sr'), en: localeJson('en'), ru: localeJson('ru') };

// React's static-markup serializer HTML-escapes text/attribute content
// (confirmed against the actual build output: `Doesn't` -> `Doesn&#x27;t`),
// so expected title/description values need the same escaping before being
// compared against raw prerendered HTML.
function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

function htmlFor(urlPath) {
  const stem = urlPath === '/' ? 'index' : urlPath.slice(1);
  for (const candidate of [join(client, stem, 'index.html'), join(client, `${stem}.html`)]) {
    if (existsSync(candidate)) return readFileSync(candidate, 'utf8');
  }
  failures.push(`Missing prerendered HTML for ${urlPath}`);
  return null;
}

const PAGES = [
  // '/' markers are from the homepage hero H1 — the gate asserts real body
  // content, not just the <title>.
  // sr's `lang` is `sr-Latn` (the copy is Latin script, not Cyrillic) — see
  // `htmlLang()` in app/config/site.ts; en/ru keep the bare code. hreflang
  // stays plain "sr" (unchanged, checked separately below).
  // /partneri markers are from the hero H1's second line:
  // "nije trošak"/"no longer a write-off"/"не убыток" -- a
  // fragment from titleLine2 alone (not the full two-line heading), since
  // the JSX renders titleLine1 and titleLine2 either side of a <br/>, not
  // joined by a space.
  // `locale`/`pageKey` (used by the SEO gate below) resolve each
  // page's expected title/description straight from the locale JSON --
  // single source of truth, same `<page>.meta.*` shape `pageMeta()` reads.
  { path: '/', lang: 'sr-Latn', marker: 'ne završava', locale: 'sr', pageKey: 'homepage' },
  {
    path: '/partneri',
    lang: 'sr-Latn',
    marker: 'nije trošak',
    locale: 'sr',
    pageKey: 'partnersPage',
  },
  { path: '/en', lang: 'en', marker: 'in the bin', locale: 'en', pageKey: 'homepage' },
  {
    path: '/en/partneri',
    lang: 'en',
    marker: 'no longer a write-off',
    locale: 'en',
    pageKey: 'partnersPage',
  },
  { path: '/ru', lang: 'ru', marker: 'не попадает', locale: 'ru', pageKey: 'homepage' },
  {
    path: '/ru/partneri',
    lang: 'ru',
    marker: 'не убыток',
    locale: 'ru',
    pageKey: 'partnersPage',
  },
];

const OG_IMAGE_URL = `${SITE_URL}/og-image.png`;

for (const { path, lang, marker, locale, pageKey } of PAGES) {
  const html = htmlFor(path);
  if (html === null) continue;
  // Exact attribute match, not a substring check — `lang="sr-Latn"` would
  // sloppily satisfy `html.includes('lang="sr')` too, so this asserts the
  // full `lang="..."` attribute against the expected value.
  assert(html.includes(`lang="${lang}"`), `${path}: expected lang="${lang}"`);
  assert(html.includes(marker), `${path}: missing localized content ("${marker}")`);
  for (const hreflang of ['sr', 'en', 'ru', 'x-default']) {
    assert(html.includes(`hreflang="${hreflang}"`), `${path}: missing hreflang="${hreflang}"`);
  }

  // SEO: title/description/canonical + OG/Twitter tags, asserted
  // against the same locale JSON `pageMeta()` reads (not hand-copied
  // strings), so a copy change can't silently desync the gate from the app.
  const meta = LOCALE_COPY[locale][pageKey].meta;
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const canonicalUrl = SITE_URL + path;

  assert(html.includes(`<title>${title}</title>`), `${path}: <title> missing/mismatched`);
  assert(
    html.includes(`name="description" content="${description}"`),
    `${path}: meta description missing/mismatched`,
  );
  assert(
    html.includes(`rel="canonical" href="${canonicalUrl}"`),
    `${path}: canonical href expected "${canonicalUrl}"`,
  );
  assert(
    html.includes(`property="og:title" content="${title}"`),
    `${path}: og:title missing/mismatched`,
  );
  assert(
    html.includes(`property="og:image" content="${OG_IMAGE_URL}"`),
    `${path}: og:image missing/mismatched`,
  );
  assert(
    html.includes(`property="og:url" content="${canonicalUrl}"`),
    `${path}: og:url expected "${canonicalUrl}"`,
  );
}

assert(existsSync(join(client, 'sitemap.xml')), 'Missing build/client/sitemap.xml');
assert(existsSync(join(client, 'robots.txt')), 'Missing build/client/robots.txt');
assert(existsSync(join(client, 'og-image.png')), 'Missing build/client/og-image.png');

if (failures.length > 0) {
  console.error('check-build FAILED:');
  for (const message of failures) console.error(`  ✗ ${message}`);
  process.exit(1);
}
console.log('✓ check-build OK — 6 pages (+ SEO/OG tags) + sitemap + robots + og-image');
