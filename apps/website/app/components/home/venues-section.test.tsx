import { act, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import {
  EXAMPLE_CODE,
  EXAMPLE_CODE_2,
  EXAMPLE_CUSTOMER,
  EXAMPLE_CUSTOMER_2,
  EXAMPLE_RESERVED_COUNT,
  EXAMPLE_TOTAL_AMOUNT,
  MORPH_INTERVAL_MS,
} from '../../config/home-content';
import { VenuesSection } from './venues-section';

function renderWithLocale(ui: React.ReactElement) {
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

describe('VenuesSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts on morph state 1', () => {
    renderWithLocale(<VenuesSection />);
    expect(screen.getByTestId('venues-morph-label')).toHaveTextContent(
      sr.homepage.venues.morph.states['1'].label,
    );
  });

  it('advances to morph state 2 after MORPH_INTERVAL_MS', () => {
    renderWithLocale(<VenuesSection />);
    act(() => {
      vi.advanceTimersByTime(MORPH_INTERVAL_MS);
    });
    expect(screen.getByTestId('venues-morph-label')).toHaveTextContent(
      sr.homepage.venues.morph.states['2'].label,
    );
  });

  it('wraps from state 3 back to state 1', () => {
    renderWithLocale(<VenuesSection />);
    act(() => {
      vi.advanceTimersByTime(MORPH_INTERVAL_MS * 3);
    });
    expect(screen.getByTestId('venues-morph-label')).toHaveTextContent(
      sr.homepage.venues.morph.states['1'].label,
    );
  });

  it('changes the active progress bar index as the morph advances', () => {
    renderWithLocale(<VenuesSection />);
    expect(screen.getByTestId('venues-progress-0')).toHaveAttribute('data-active', 'true');
    expect(screen.getByTestId('venues-progress-1')).toHaveAttribute('data-active', 'false');

    act(() => {
      vi.advanceTimersByTime(MORPH_INTERVAL_MS);
    });
    expect(screen.getByTestId('venues-progress-0')).toHaveAttribute('data-active', 'false');
    expect(screen.getByTestId('venues-progress-1')).toHaveAttribute('data-active', 'true');
  });

  it('links the "Postanite partner" CTA to /partneri', () => {
    renderWithLocale(<VenuesSection />);
    expect(screen.getByRole('link', { name: sr.homepage.venues.cta })).toHaveAttribute(
      'href',
      '/partneri',
    );
  });

  it('renders the merchant panel stat cards', () => {
    renderWithLocale(<VenuesSection />);
    expect(screen.getByText(sr.homepage.venues.panel.stats.published.label)).toBeInTheDocument();
    expect(screen.getByText(sr.homepage.venues.panel.stats.reserved.label)).toBeInTheDocument();
    expect(screen.getByText(sr.homepage.venues.panel.stats.revenue.label)).toBeInTheDocument();
    expect(screen.getByText(EXAMPLE_RESERVED_COUNT)).toBeInTheDocument();
    expect(screen.getByText(EXAMPLE_TOTAL_AMOUNT)).toBeInTheDocument();
  });

  it('renders the two example reservation rows with their status pills', () => {
    renderWithLocale(<VenuesSection />);
    expect(screen.getByText(EXAMPLE_CODE)).toBeInTheDocument();
    expect(screen.getByText(EXAMPLE_CUSTOMER)).toBeInTheDocument();
    expect(
      screen.getByText(sr.homepage.venues.panel.statusCollected.replace('{{time}}', '19:38')),
    ).toBeInTheDocument();

    expect(screen.getByText(EXAMPLE_CODE_2)).toBeInTheDocument();
    expect(screen.getByText(EXAMPLE_CUSTOMER_2)).toBeInTheDocument();
    expect(screen.getByText(sr.homepage.venues.panel.statusWaiting)).toBeInTheDocument();
  });

  it('renders the empty-slot row with "Uredi ponudu" as non-interactive text (no page yet)', () => {
    renderWithLocale(<VenuesSection />);
    expect(screen.getByText(sr.homepage.venues.panel.emptySlot)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: sr.homepage.venues.panel.editOffer })).toBeNull();
    expect(screen.getByText(sr.homepage.venues.panel.editOffer)).toBeInTheDocument();
  });
});
