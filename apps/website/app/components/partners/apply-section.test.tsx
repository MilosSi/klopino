import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import en from '../../i18n/locales/en.json';
import ru from '../../i18n/locales/ru.json';
import { CONTACT_EMAIL } from '../../config/site';
import { ApplySection } from './apply-section';

const LOCALE_COPY = { sr, en, ru } as const;

const RAW_KEY_PATTERN = /\bpartnersPage\.[a-zA-Z]/;

function renderWithLocale(ui: React.ReactElement) {
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

describe('ApplySection', () => {
  beforeEach(() => {
    // LeadForm's fetch is never exercised by these layout-only tests, but
    // stub it so an accidental submit in a future test doesn't hit the
    // network.
    vi.stubGlobal('fetch', vi.fn());
  });

  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders the H2, onboarding steps and mounts the form in "${locale}" without raw keys`, async () => {
      await i18n.changeLanguage(locale);
      renderWithLocale(<ApplySection />);
      expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
        copy.partnersPage.apply.title,
      );
      expect(screen.getByText(copy.partnersPage.apply.steps['1'].title)).toBeInTheDocument();
      expect(screen.getByText(copy.partnersPage.apply.steps['4'].title)).toBeInTheDocument();
      // The form is a child component -- its own title proves it mounted.
      expect(screen.getByText(copy.partnersPage.apply.form.title)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }

  it('has id="probaj" (the nav/footer/every CTA anchor target)', () => {
    renderWithLocale(<ApplySection />);
    expect(document.getElementById('probaj')).toBeInTheDocument();
  });

  it('does not expose a contact address in the section', async () => {
    await i18n.changeLanguage('sr');
    renderWithLocale(<ApplySection />);
    expect(screen.queryByRole('link', { name: CONTACT_EMAIL })).not.toBeInTheDocument();
  });
});
