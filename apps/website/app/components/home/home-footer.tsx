/**
 * Homepage instance of the shared `SiteFooter` (see `../site-footer.tsx`) --
 * builds the homepage's columns/tagline/bottom-bar items from i18n. The
 * shared component itself takes no dependency on `react-i18next` (so it can
 * also serve the /partneri variant with different columns and a different
 * bottom-bar disclaimer line); this wrapper is where that translation
 * happens for the homepage specifically.
 */
import { useTranslation } from 'react-i18next';
import { SiteFooter } from '../site-footer';
import { mailtoHref } from '../../config/site';
import { COPYRIGHT } from '../../config/home-content';

export function HomeFooter() {
  const { t } = useTranslation('website');

  const columns = [
    {
      heading: t('homepage.footer.productHeading'),
      items: [
        { label: t('homepage.footer.linkHowItWorks'), href: '/#kako' },
        { label: t('homepage.footer.linkApp'), href: '/#app' },
        { label: t('homepage.footer.linkForVenues'), href: '/#restorani' },
      ],
    },
    {
      heading: t('homepage.footer.companyHeading'),
      items: [
        { label: t('homepage.footer.linkContact'), href: mailtoHref() },
        // No href -- renders as plain text (no legal page yet).
        { label: t('homepage.footer.linkTerms') },
      ],
    },
    {
      heading: t('homepage.footer.appHeading'),
      items: [
        // No href -- the apps don't exist yet.
        { label: t('homepage.footer.appStoreUnpublished') },
        { label: t('homepage.footer.googlePlayUnpublished') },
      ],
    },
  ];

  return (
    <SiteFooter
      tagline={t('homepage.footer.tagline')}
      columns={columns}
      bottomItems={[COPYRIGHT, t('homepage.footer.location')]}
    />
  );
}
