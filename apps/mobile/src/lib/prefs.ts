import { colorScheme } from 'nativewind';
import i18n, { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from '../i18n';
import { getItem, setItem } from './storage';

/**
 * User preferences (theme + language), persisted across launches. Defaults are
 * LIGHT and sr — never the device scheme/locale; both change only via the
 * explicit switches (Welcome / Profil).
 */

const THEME_KEY = 'so.theme';
const LOCALE_KEY = 'so.locale';
const NOTIFICATIONS_KEY = 'so.notifications';
const ONBOARDING_KEY = 'so.onboardingSeen';

export type Theme = 'light' | 'dark';

/** Notifications master switch (default ON). The preference is consulted
 * before registering a push token. */
export async function setNotificationsEnabled(enabled: boolean): Promise<void> {
  await setItem(NOTIFICATIONS_KEY, enabled ? 'on' : 'off');
}

export async function getNotificationsEnabled(): Promise<boolean> {
  return (await getItem(NOTIFICATIONS_KEY)) !== 'off';
}

/** Once per device: the 3-screen "kako radi" intro after registration. */
export async function markOnboardingSeen(): Promise<void> {
  await setItem(ONBOARDING_KEY, 'yes');
}

export async function getOnboardingSeen(): Promise<boolean> {
  return (await getItem(ONBOARDING_KEY)) === 'yes';
}

export async function setAppTheme(theme: Theme): Promise<void> {
  colorScheme.set(theme);
  await setItem(THEME_KEY, theme);
}

export async function setAppLocale(locale: Locale): Promise<void> {
  await i18n.changeLanguage(locale);
  await setItem(LOCALE_KEY, locale);
}

/** Apply stored preferences on boot (falling back to light + sr). */
export async function loadPrefs(): Promise<void> {
  const [storedTheme, storedLocale] = await Promise.all([getItem(THEME_KEY), getItem(LOCALE_KEY)]);
  colorScheme.set(storedTheme === 'dark' ? 'dark' : 'light');
  const locale = (SUPPORTED_LOCALES as readonly string[]).includes(storedLocale ?? '')
    ? (storedLocale as Locale)
    : DEFAULT_LOCALE;
  if (locale !== i18n.language) await i18n.changeLanguage(locale);
}
