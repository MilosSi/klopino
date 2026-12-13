import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SUPPORTED_LOCALES, type Locale } from '../../i18n';
import { useTheme } from '../../lib/theme-context';
import { Wordmark } from '../../ui/wordmark';
import { AuthSlider } from './auth-slider';

const LOCALE_LABELS: Record<Locale, string> = { sr: 'SR', en: 'EN', ru: 'RU' };

/** Sun icon — shown in dark mode (click to go light). */
function SunIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

/** Moon icon — shown in light mode (click to go dark). */
function MoonIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  );
}

/**
 * The split auth frame shared by login / forgot / reset: a cream form column
 * on the left (logo top, centered form block, footer controls bottom) and the
 * crossfading image slider on the right. The whole tree is wrapped in `.zlg`
 * so the auth-scoped tokens apply; theme + language are driven by our
 * global systems (useTheme toggles `.dark`; i18next switches the locale).
 */
export function AuthShell({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation('venue');
  const { theme, toggle } = useTheme();
  const isDark = theme === 'dark';

  const activeLocale = SUPPORTED_LOCALES.includes(i18n.language as Locale)
    ? (i18n.language as Locale)
    : SUPPORTED_LOCALES[0];

  return (
    <div className="zlg">
      <div className="zlg-split">
        {/* ---------- LEFT — form column ---------- */}
        <div className="zlg-auth">
          {/* logo — our Klopino wordmark */}
          <Wordmark className="text-xl" />

          {/* form block — vertically + horizontally centered in the column */}
          <div
            style={{
              width: '100%',
              maxWidth: 386,
              alignSelf: 'center',
              padding: '40px 0',
            }}
          >
            {children}
          </div>

          {/* footer controls */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div
              style={{ display: 'inline-flex', gap: 2 }}
              role="group"
              aria-label={t('language', { ns: 'common' })}
            >
              {SUPPORTED_LOCALES.map((locale) => {
                const isActive = locale === activeLocale;
                return (
                  <button
                    key={locale}
                    type="button"
                    onClick={() => void i18n.changeLanguage(locale)}
                    aria-pressed={isActive}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '8px',
                      border: 'none',
                      background: 'transparent',
                      color: isActive ? 'var(--ink)' : 'var(--faint)',
                      fontFamily: "'Commissioner Variable', sans-serif",
                      fontSize: '12.5px',
                      fontWeight: isActive ? 600 : 500,
                      letterSpacing: '0.04em',
                      cursor: 'pointer',
                      transition: 'color .15s',
                    }}
                  >
                    {LOCALE_LABELS[locale]}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={toggle}
              aria-label={t('a11y.toggleTheme')}
              className="zlg-theme"
              style={{
                width: 34,
                height: 34,
                borderRadius: 9,
                border: '1px solid var(--line)',
                background: 'transparent',
                color: 'var(--muted)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'color .15s, border-color .15s',
              }}
            >
              {isDark ? <SunIcon /> : <MoonIcon />}
            </button>
          </div>
        </div>

        {/* ---------- RIGHT — image slider ---------- */}
        <AuthSlider />
      </div>
    </div>
  );
}
