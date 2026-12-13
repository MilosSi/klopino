import { useTranslation } from 'react-i18next';
import { SUPPORTED_LOCALES, type Locale } from '../i18n';
import { cn } from '../lib/cn';

const LABELS: Record<Locale, string> = { sr: 'SR', en: 'EN', ru: 'RU' };

/** Compact sr/en/ru language switcher used in the auth screens and the shell. */
export function LocaleSwitcher() {
  const { i18n, t } = useTranslation('common');
  const active = SUPPORTED_LOCALES.includes(i18n.language as Locale)
    ? (i18n.language as Locale)
    : SUPPORTED_LOCALES[0];

  return (
    <div className="inline-flex items-center gap-1" role="group" aria-label={t('language')}>
      {SUPPORTED_LOCALES.map((locale) => {
        const isActive = locale === active;
        return (
          <button
            key={locale}
            type="button"
            onClick={() => void i18n.changeLanguage(locale)}
            aria-pressed={isActive}
            className={cn(
              'rounded-md px-2 py-1 text-xs font-bold transition-colors',
              isActive ? 'bg-surface-2 text-ink' : 'text-muted hover:text-ink',
            )}
          >
            {LABELS[locale]}
          </button>
        );
      })}
    </div>
  );
}
