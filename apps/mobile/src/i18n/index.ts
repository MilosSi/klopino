import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import ru from './locales/ru.json';
import sr from './locales/sr.json';

export const SUPPORTED_LOCALES = ['sr', 'en', 'ru'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'sr';

// sr is ALWAYS the boot language (same rule as the web app) — the pilot market
// is Serbian; en/ru are a manual switch in Profil, never a device-locale guess.
// eslint-disable-next-line import/no-named-as-default-member -- i18next's `.use` is the documented init chain
void i18n.use(initReactI18next).init({
  resources: {
    sr: { translation: sr },
    en: { translation: en },
    ru: { translation: ru },
  },
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: [...SUPPORTED_LOCALES],
  interpolation: { escapeValue: false },
});

export default i18n;
