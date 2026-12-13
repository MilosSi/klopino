/**
 * /partneri instance of the shared `SiteFooter` (see `../site-footer.tsx`)
 * -- three columns: **Za partnere** (three
 * in-page anchors), **Klopino** (a real "Za korisnike" link to the
 * homepage, mailto Kontakt, and a plain-text "Uslovi korišćenja" -- no
 * legal page yet, same deviation as `HomeFooter`), **Kontakt** (the
 * contact address as a mailto link + a plain-text city). Bottom bar is
 * just copyright + city -- no "primer" (sample data) disclaimer, as
 * everywhere else on this page.
 */
import { useTranslation } from 'react-i18next';
import { SiteFooter } from '../site-footer';
import { CONTACT_EMAIL, mailtoHref } from '../../config/site';
import { COPYRIGHT } from '../../config/partners-content';

export function PartnersFooter() {
  const { t } = useTranslation('website');

  const columns = [
    {
      heading: t('partnersPage.footer.partnersHeading'),
      items: [
        { label: t('partnersPage.footer.linkBill'), href: '#racun' },
        { label: t('partnersPage.footer.linkHow'), href: '#panel' },
        { label: t('partnersPage.footer.linkRisk'), href: '#rizik' },
      ],
    },
    {
      heading: t('partnersPage.footer.brandHeading'),
      items: [
        { label: t('partnersPage.footer.linkConsumers'), href: '/' },
        { label: t('partnersPage.footer.linkContact'), href: mailtoHref() },
        // No href -- renders as plain text (no legal page yet), same
        // deviation as the homepage's HomeFooter.
        { label: t('partnersPage.footer.linkTerms') },
      ],
    },
    {
      heading: t('partnersPage.footer.contactHeading'),
      items: [
        { label: CONTACT_EMAIL, href: mailtoHref() },
        { label: t('partnersPage.footer.location') },
      ],
    },
  ];

  return (
    <SiteFooter
      tagline={t('partnersPage.footer.tagline')}
      columns={columns}
      bottomItems={[COPYRIGHT, t('partnersPage.footer.location')]}
    />
  );
}
