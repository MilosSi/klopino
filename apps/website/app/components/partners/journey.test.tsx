import { act, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import en from '../../i18n/locales/en.json';
import ru from '../../i18n/locales/ru.json';
import { JOURNEY_INTERVAL_MS } from '../../config/partners-content';
import { Journey } from './journey';

const LOCALE_COPY = { sr, en, ru } as const;

const RAW_KEY_PATTERN = /\bpartnersPage\.[a-zA-Z]/;

function renderWithLocale(ui: React.ReactElement) {
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

function mockMatchMedia(reducedMotion: boolean): void {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reducedMotion && query === '(prefers-reduced-motion: reduce)',
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
    onchange: null,
  })) as unknown as typeof window.matchMedia;
}

describe('Journey', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockMatchMedia(false);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders the title, all 5 step titles and the quote in "${locale}" without raw keys`, async () => {
      await i18n.changeLanguage(locale);
      renderWithLocale(<Journey />);
      const heading = screen.getByRole('heading', { level: 2 });
      expect(heading).toHaveTextContent(copy.partnersPage.journey.titleLine1);
      expect(heading).toHaveTextContent(copy.partnersPage.journey.titleLine2);
      for (const key of ['1', '2', '3', '4', '5'] as const) {
        expect(screen.getByText(copy.partnersPage.journey.steps[key].title)).toBeInTheDocument();
      }
      expect(screen.getByText(copy.partnersPage.journey.quote)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }

  describe('sr behavior', () => {
    beforeEach(async () => {
      await i18n.changeLanguage('sr');
    });

    it('starts with only card 1 reached, cards 2-5 not reached', () => {
      renderWithLocale(<Journey />);
      expect(screen.getByTestId('journey-card-1')).toHaveAttribute('data-state', 'reached');
      expect(screen.getByTestId('journey-card-2')).toHaveAttribute('data-state', 'not-reached');
      expect(screen.getByTestId('journey-card-5')).toHaveAttribute('data-state', 'not-reached');
    });

    it('advances to card 2 reached after JOURNEY_INTERVAL_MS', () => {
      renderWithLocale(<Journey />);
      act(() => {
        vi.advanceTimersByTime(JOURNEY_INTERVAL_MS);
      });
      expect(screen.getByTestId('journey-card-1')).toHaveAttribute('data-state', 'reached');
      expect(screen.getByTestId('journey-card-2')).toHaveAttribute('data-state', 'reached');
      expect(screen.getByTestId('journey-card-3')).toHaveAttribute('data-state', 'not-reached');
    });

    it('initializes all 5 cards reached under reduced motion, card 5 inverted', () => {
      mockMatchMedia(true);
      renderWithLocale(<Journey />);
      act(() => {});
      expect(screen.getByTestId('journey-card-1')).toHaveAttribute('data-state', 'reached');
      expect(screen.getByTestId('journey-card-4')).toHaveAttribute('data-state', 'reached');
      expect(screen.getByTestId('journey-card-5')).toHaveAttribute(
        'data-state',
        'reached-inverted',
      );
    });

    it('carries the load-bearing wrapping-flex sizing on every card (flex, not grid)', () => {
      renderWithLocale(<Journey />);
      for (const n of [1, 2, 3, 4, 5]) {
        const card = screen.getByTestId(`journey-card-${n}`);
        expect(card.style.flex).toBe('1 1 136px');
        expect(card.style.maxWidth).toBe('100%');
      }
    });

    it('closes with an ink "Postani partner" CTA linking to #probaj', () => {
      renderWithLocale(<Journey />);
      expect(screen.getByRole('link', { name: sr.partnersPage.journey.cta })).toHaveAttribute(
        'href',
        '#probaj',
      );
    });
  });
});
