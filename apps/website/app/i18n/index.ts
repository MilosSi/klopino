import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import websiteSr from './locales/sr.json';
import websiteEn from './locales/en.json';
import websiteRu from './locales/ru.json';
import { DEFAULT_LOCALE, LOCALES } from '../config/site';

export const resources = {
  sr: { website: websiteSr },
  en: { website: websiteEn },
  ru: { website: websiteRu },
} as const;

void i18n.use(initReactI18next).init({
  resources,
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: LOCALES,
  ns: ['website'],
  defaultNS: 'website',
  interpolation: { escapeValue: false },
  // With bundled `resources`, i18next's init() runs synchronously regardless
  // of this flag. `initAsync: false` is kept anyway to make the synchronous-
  // init requirement explicit for prerender (build-time SSR renders right
  // after import, before any async init callback could fire).
  // (i18next 26 renamed `initImmediate` -> `initAsync`, same inverted meaning.)
  initAsync: false,
});

export default i18n;
