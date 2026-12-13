import { DEFAULT_LOCALE, LOCALES, localePath, PAGES, SITE_URL } from '../config/site';

// Resource route (no default export) — prerendered to build/client/sitemap.xml.
export function loader(): Response {
  const absolute = (path: string): string => (path === '/' ? `${SITE_URL}/` : `${SITE_URL}${path}`);
  const entries = PAGES.flatMap((page) => {
    const alternates = [
      ...LOCALES.map(
        (l) =>
          `<xhtml:link rel="alternate" hreflang="${l}" href="${absolute(localePath(l, page))}"/>`,
      ),
      `<xhtml:link rel="alternate" hreflang="x-default" href="${absolute(localePath(DEFAULT_LOCALE, page))}"/>`,
    ].join('');
    return LOCALES.map(
      (locale) => `<url><loc>${absolute(localePath(locale, page))}</loc>${alternates}</url>`,
    );
  }).join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${entries}</urlset>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
}
