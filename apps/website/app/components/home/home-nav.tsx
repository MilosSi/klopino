/**
 * Homepage instance of the shared `SiteNav` (see `../site-nav.tsx`) --
 * builds the homepage's link set/CTA/menu label from i18n. The shared
 * component itself takes no dependency on `react-i18next` (so it can also
 * serve the /partneri variant with a different link set and a "za
 * partnere" badge); this wrapper is where that translation happens for the
 * homepage specifically. Homepage has no badge (undefined -- the shared
 * component only renders one when given).
 *
 * Route-absolute anchors (`/#anchor`, not bare `#anchor`): `SiteNav` also
 * renders on routes other than "/" (e.g. /partneri), where a bare fragment
 * would try to scroll within the current page instead of navigating home.
 * From "/" itself the browser still treats `/#kako` as an in-page fragment
 * jump (same path, only the hash differs), so this is a strict improvement
 * with no behavior change on the homepage.
 */
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { SiteNav } from '../site-nav';
import { DEFAULT_LOCALE, isLocale, LOCALE_LABELS, LOCALES, localePath } from '../../config/site';

export function HomeNav() {
  const { t } = useTranslation('website');
  const params = useParams();
  const locale = isLocale(params.locale) ? params.locale : DEFAULT_LOCALE;
  const languageLinks = LOCALES.map((candidate) => ({
    label: LOCALE_LABELS[candidate],
    short: candidate.toUpperCase(),
    href: localePath(candidate, '/'),
    active: candidate === locale,
  }));

  const links = [
    { href: '/#kako', label: t('homepage.nav.howItWorks') },
    { href: '/#app', label: t('homepage.nav.app') },
    { href: '/#restorani', label: t('homepage.nav.forVenues') },
  ];

  return (
    <SiteNav
      links={links}
      cta={{ href: '/partneri', label: t('homepage.nav.cta') }}
      menuLabel={t('homepage.nav.menuLabel')}
      languageLinks={languageLinks}
    />
  );
}
