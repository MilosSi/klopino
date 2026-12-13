import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import { PartnersNav } from './partners-nav';

function renderNav() {
  return render(
    <I18nextProvider i18n={i18n}>
      <PartnersNav />
    </I18nextProvider>,
  );
}

describe('PartnersNav', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
  });

  it('translates the four section links to their bare-hash anchors', () => {
    renderNav();
    expect(screen.getByRole('link', { name: sr.partnersPage.nav.linkBill })).toHaveAttribute(
      'href',
      '#racun',
    );
    expect(screen.getByRole('link', { name: sr.partnersPage.nav.linkGuests })).toHaveAttribute(
      'href',
      '#gosti',
    );
    expect(screen.getByRole('link', { name: sr.partnersPage.nav.linkHow })).toHaveAttribute(
      'href',
      '#panel',
    );
    expect(screen.getByRole('link', { name: sr.partnersPage.nav.linkRisk })).toHaveAttribute(
      'href',
      '#rizik',
    );
  });

  it('translates the CTA pill pointing at #probaj', () => {
    renderNav();
    expect(screen.getByRole('link', { name: sr.partnersPage.nav.cta })).toHaveAttribute(
      'href',
      '#probaj',
    );
  });

  it('renders the "za partnere" badge (the /partneri variant, unlike the homepage)', () => {
    renderNav();
    expect(screen.getByText(sr.partnersPage.nav.badge)).toBeInTheDocument();
  });

  it('translates the mobile hamburger accessible name', () => {
    renderNav();
    expect(screen.getByRole('button', { name: sr.partnersPage.nav.menuLabel })).toBeInTheDocument();
  });

  it('renders the sr/en/ru desktop language codes, sr active, pointing at /partneri in each locale', () => {
    renderNav();
    expect(screen.getByRole('link', { name: 'SR' })).toHaveAttribute('href', '/partneri');
    expect(screen.getByRole('link', { name: 'EN' })).toHaveAttribute('href', '/en/partneri');
    expect(screen.getByRole('link', { name: 'RU' })).toHaveAttribute('href', '/ru/partneri');
    expect(screen.getByRole('link', { name: 'SR' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: 'EN' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'RU' })).not.toHaveAttribute('aria-current');
  });
});
