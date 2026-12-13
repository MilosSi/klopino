/**
 * /partneri instance of the shared `SiteNav` (see `../site-nav.tsx`) --
 * builds the "za partnere" badge + link set/CTA from i18n. Anchors are bare
 * `#hash` links (not route-absolute like `HomeNav`'s): this component only
 * ever renders on the /partneri route itself, where a same-page in-page
 * jump is exactly what's wanted, in every locale prefix (`/partneri`,
 * `/en/partneri`, `/ru/partneri` all keep their own hash targets).
 */
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { SiteNav } from '../site-nav';
import { DEFAULT_LOCALE, isLocale, LOCALE_LABELS, LOCALES, localePath } from '../../config/site';

export function PartnersNav() {
  const { t } = useTranslation('website');
  const params = useParams();
  const locale = isLocale(params.locale) ? params.locale : DEFAULT_LOCALE;
  const languageLinks = LOCALES.map((candidate) => ({
    label: LOCALE_LABELS[candidate],
    short: candidate.toUpperCase(),
    href: localePath(candidate, '/partneri'),
    active: candidate === locale,
  }));

  const links = [
    { href: '#racun', label: t('partnersPage.nav.linkBill') },
    { href: '#gosti', label: t('partnersPage.nav.linkGuests') },
    { href: '#panel', label: t('partnersPage.nav.linkHow') },
    { href: '#rizik', label: t('partnersPage.nav.linkRisk') },
  ];

  return (
    <SiteNav
      links={links}
      cta={{ href: '#probaj', label: t('partnersPage.nav.cta') }}
      badge={t('partnersPage.nav.badge')}
      menuLabel={t('partnersPage.nav.menuLabel')}
      languageLinks={languageLinks}
    />
  );
}
