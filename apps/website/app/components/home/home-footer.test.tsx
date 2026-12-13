import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import { CONTACT_EMAIL } from '../../config/site';
import { HomeFooter } from './home-footer';

function renderFooter() {
  return render(
    <I18nextProvider i18n={i18n}>
      <HomeFooter />
    </I18nextProvider>,
  );
}

describe('HomeFooter', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
  });

  it('renders the app-store entries as plain text, not links (the apps do not exist yet)', () => {
    renderFooter();
    expect(screen.queryByRole('link', { name: sr.homepage.footer.appStoreUnpublished })).toBeNull();
    expect(
      screen.queryByRole('link', { name: sr.homepage.footer.googlePlayUnpublished }),
    ).toBeNull();
    expect(screen.getByText(sr.homepage.footer.appStoreUnpublished)).toBeInTheDocument();
    expect(screen.getByText(sr.homepage.footer.googlePlayUnpublished)).toBeInTheDocument();
  });

  it('renders "Uslovi korišćenja" as plain text, not a link (no legal page yet)', () => {
    renderFooter();
    expect(screen.queryByRole('link', { name: sr.homepage.footer.linkTerms })).toBeNull();
    expect(screen.getByText(sr.homepage.footer.linkTerms)).toBeInTheDocument();
  });

  it('mailtos the Kontakt link to CONTACT_EMAIL', () => {
    renderFooter();
    expect(screen.getByRole('link', { name: sr.homepage.footer.linkContact })).toHaveAttribute(
      'href',
      `mailto:${CONTACT_EMAIL}`,
    );
  });

  it('renders the location in the bottom bar', () => {
    renderFooter();
    expect(screen.getByText(sr.homepage.footer.location)).toBeInTheDocument();
  });

  it('renders the tagline', () => {
    renderFooter();
    expect(screen.getByText(sr.homepage.footer.tagline)).toBeInTheDocument();
  });
});
