import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import commonEn from './locales/common/en.json';
import commonRu from './locales/common/ru.json';
import commonSr from './locales/common/sr.json';
import adminEn from './locales/admin/en.json';
import adminRu from './locales/admin/ru.json';
import adminSr from './locales/admin/sr.json';
import venueEn from './locales/venue/en.json';
import venueRu from './locales/venue/ru.json';
import venueSr from './locales/venue/sr.json';

export const SUPPORTED_LOCALES = ['sr', 'en', 'ru'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'sr';

// Per-area namespaces (common is shared; venue/admin are areas). The buyer
// surface moved to the native app (apps/mobile) — its namespace lives there.
export const resources = {
  sr: { common: commonSr, venue: venueSr, admin: adminSr },
  en: { common: commonEn, venue: venueEn, admin: adminEn },
  ru: { common: commonRu, venue: venueRu, admin: adminRu },
} as const;

void i18n.use(initReactI18next).init({
  resources,
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: SUPPORTED_LOCALES,
  ns: ['common', 'venue', 'admin'],
  defaultNS: 'common',
  interpolation: { escapeValue: false },
});

/** `<html lang>` follows the active language; Serbian UI copy is Latin script. */
function syncDocumentLang(language: string): void {
  document.documentElement.lang = language === 'sr' ? 'sr-Latn' : language;
}
syncDocumentLang(i18n.language);
i18n.on('languageChanged', syncDocumentLang);

export default i18n;
