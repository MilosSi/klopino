import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import { CONTACT_EMAIL } from '../../config/site';
import { PartnersFooter } from './partners-footer';

function renderFooter() {
  return render(
    <I18nextProvider i18n={i18n}>
      <PartnersFooter />
    </I18nextProvider>,
  );
}

describe('PartnersFooter', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
  });

  it('links the three "Za partnere" items to their in-page anchors', () => {
    renderFooter();
    expect(screen.getByRole('link', { name: sr.partnersPage.footer.linkBill })).toHaveAttribute(
      'href',
      '#racun',
    );
    expect(screen.getByRole('link', { name: sr.partnersPage.footer.linkHow })).toHaveAttribute(
      'href',
      '#panel',
    );
    expect(screen.getByRole('link', { name: sr.partnersPage.footer.linkRisk })).toHaveAttribute(
      'href',
      '#rizik',
    );
  });

  it('links "Za korisnike" back to the homepage', () => {
    renderFooter();
    expect(
      screen.getByRole('link', { name: sr.partnersPage.footer.linkConsumers }),
    ).toHaveAttribute('href', '/');
  });

  it('mailtos the Klopino-column Kontakt link to CONTACT_EMAIL', () => {
    renderFooter();
    expect(screen.getByRole('link', { name: sr.partnersPage.footer.linkContact })).toHaveAttribute(
      'href',
      `mailto:${CONTACT_EMAIL}`,
    );
  });

  it('renders "Uslovi korišćenja" as plain text, not a link (no legal page yet)', () => {
    renderFooter();
    expect(screen.queryByRole('link', { name: sr.partnersPage.footer.linkTerms })).toBeNull();
    expect(screen.getByText(sr.partnersPage.footer.linkTerms)).toBeInTheDocument();
  });

  it('shows the contact email as a mailto link in the Kontakt column', () => {
    renderFooter();
    expect(screen.getByRole('link', { name: CONTACT_EMAIL })).toHaveAttribute(
      'href',
      `mailto:${CONTACT_EMAIL}`,
    );
  });

  it('renders the location and does NOT render the "primer" disclaimer', () => {
    renderFooter();
    expect(screen.getAllByText(sr.partnersPage.footer.location).length).toBeGreaterThan(0);
    expect(screen.queryByText(/primer/i)).toBeNull();
  });

  it('renders the tagline', () => {
    renderFooter();
    expect(screen.getByText(sr.partnersPage.footer.tagline)).toBeInTheDocument();
  });
});
