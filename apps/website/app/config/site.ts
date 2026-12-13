// All public-site constants in ONE place: the prerender list
// (react-router.config.ts), sitemap, hreflang, and mailto all derive from this.
export const SITE_URL = 'https://klopino.example';
export const CONTACT_EMAIL = 'partneri@klopino.example';

/** `mailto:` link to the contact address, optionally with an encoded, i18n subject. */
export function mailtoHref(subject?: string): string {
  return subject === undefined
    ? `mailto:${CONTACT_EMAIL}`
    : `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`;
}

export const LOCALES = ['sr', 'en', 'ru'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'sr';

// Language endonyms (each language's own name for itself, e.g. "Русский" for
// Russian) are locale-invariant -- the Russian label is "Русский" whether the
// page is shown in sr, en, or ru. They are NOT translated UI copy, so they
// live here as constants rather than i18n keys: an i18n key would need the
// same Cyrillic value duplicated into sr.json/en.json too, which the
// check-diacritics/check-cyrillic CI gates would flag as wrong-script content
// for those locales.
export const LOCALE_LABELS: Record<Locale, string> = {
  sr: 'Srpski',
  en: 'English',
  ru: 'Русский',
};

export const PAGES = ['/', '/partneri'] as const;
export type Page = (typeof PAGES)[number];

export function isLocale(value: string | undefined): value is Locale {
  return (LOCALES as readonly string[]).includes(value ?? '');
}

// `<html lang>` per locale. sr copy is written in Latin script (not Cyrillic),
// so the plain ISO code `sr` is ambiguous/wrong for that — BCP 47 `sr-Latn` is
// the correct script-qualified tag. en/ru have only one script in use, so the
// bare code is already correct. hreflang codes (SeoLinks/sitemap) are
// deliberately NOT changed to match — `sr` there is a valid, already-published
// region-agnostic hreflang and changing the canonical set is out of scope.
export function htmlLang(locale: Locale): string {
  return locale === 'sr' ? 'sr-Latn' : locale;
}

/** Full path for a page in a given locale: sr has no prefix, en/ru are prefixed. */
export function localePath(locale: Locale, page: Page): string {
  if (locale === DEFAULT_LOCALE) return page;
  return page === '/' ? `/${locale}` : `/${locale}${page}`;
}

/** All (page x locale) paths — the prerender list. */
export function prerenderPaths(): string[] {
  return LOCALES.flatMap((locale) => PAGES.map((page) => localePath(locale, page)));
}

/**
 * Validates the `:locale?` URL param: absence is allowed (sr on the root
 * path), as is an en/ru prefix. An unknown value or an explicit "sr" prefix
 * (duplicate content) -> 404.
 */
export function assertLocaleParam(value: string | undefined): void {
  if (value === undefined) return;
  if (!isLocale(value) || value === DEFAULT_LOCALE) {
    throw new Response('Not Found', { status: 404 });
  }
}
