import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import { HomeNav } from './home-nav';

function renderNav() {
  return render(
    <I18nextProvider i18n={i18n}>
      <HomeNav />
    </I18nextProvider>,
  );
}

describe('HomeNav', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
  });

  it('translates the three section links to their route-absolute anchors', () => {
    renderNav();
    expect(screen.getByRole('link', { name: sr.homepage.nav.howItWorks })).toHaveAttribute(
      'href',
      '/#kako',
    );
    expect(screen.getByRole('link', { name: sr.homepage.nav.app })).toHaveAttribute(
      'href',
      '/#app',
    );
    expect(screen.getByRole('link', { name: sr.homepage.nav.forVenues })).toHaveAttribute(
      'href',
      '/#restorani',
    );
  });

  it('translates the CTA pill pointing at the /partneri page', () => {
    renderNav();
    expect(screen.getByRole('link', { name: sr.homepage.nav.cta })).toHaveAttribute(
      'href',
      '/partneri',
    );
  });

  it('translates the mobile hamburger accessible name', () => {
    renderNav();
    expect(screen.getByRole('button', { name: sr.homepage.nav.menuLabel })).toBeInTheDocument();
  });

  it('renders no "za partnere" badge (homepage variant)', () => {
    renderNav();
    expect(screen.queryByText('za partnere')).toBeNull();
  });

  it('renders the sr/en/ru desktop language codes, sr active, pointing at the homepage in each locale', () => {
    renderNav();
    expect(screen.getByRole('link', { name: 'SR' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'EN' })).toHaveAttribute('href', '/en');
    expect(screen.getByRole('link', { name: 'RU' })).toHaveAttribute('href', '/ru');
    expect(screen.getByRole('link', { name: 'SR' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: 'EN' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'RU' })).not.toHaveAttribute('aria-current');
  });
});
