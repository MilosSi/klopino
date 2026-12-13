import { act, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import en from '../../i18n/locales/en.json';
import ru from '../../i18n/locales/ru.json';
import { CHAIN_INTERVAL_MS, OUTCOME_BIN_VALUE } from '../../config/partners-content';
import { PartnersHero } from './hero';
import { HookSection } from './hook-section';
import { Objection } from './objection';
import { Benefits } from './benefits';
import { Scarcity } from './scarcity';
import { Conclusion } from './conclusion';

const LOCALE_COPY = { sr, en, ru } as const;

// Guards against a raw i18n key leaking into rendered output (missing
// translation falling back to the literal key) -- same pattern as
// routes/pages.test.tsx's RAW_KEY_PATTERN, extended to the partnersPage.*
// namespace these new sections read from.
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

describe('PartnersHero', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockMatchMedia(false);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders the hero H1 and bold lead phrase in "${locale}" without raw keys`, async () => {
      await i18n.changeLanguage(locale);
      renderWithLocale(<PartnersHero />);
      const heading = screen.getByRole('heading', { level: 1 });
      expect(heading).toHaveTextContent(copy.partnersPage.hero.titleLine1);
      expect(heading).toHaveTextContent(copy.partnersPage.hero.titleLine2);
      expect(screen.getByText(copy.partnersPage.hero.leadBold)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }

  describe('sr behavior', () => {
    beforeEach(async () => {
      await i18n.changeLanguage('sr');
    });

    it('points the primary CTA at #probaj and the ghost CTA at #racun', () => {
      renderWithLocale(<PartnersHero />);
      expect(screen.getByRole('link', { name: sr.partnersPage.hero.ctaPrimary })).toHaveAttribute(
        'href',
        '#probaj',
      );
      expect(
        screen.getByRole('link', { name: new RegExp(sr.partnersPage.hero.ctaSecondary) }),
      ).toHaveAttribute('href', '#racun');
    });

    it('starts the value chain on cell 1 active, cell 2 not reached, with caption 1', () => {
      renderWithLocale(<PartnersHero />);
      expect(screen.getByTestId('chain-cell-1')).toHaveAttribute('data-state', 'active');
      expect(screen.getByTestId('chain-cell-2')).toHaveAttribute('data-state', 'not-reached');
      expect(screen.getByTestId('chain-caption')).toHaveTextContent(
        sr.partnersPage.hero.chain.captions['1'],
      );
    });

    it('advances to cell 2 active (cell 1 reached) after CHAIN_INTERVAL_MS, with caption 2', () => {
      renderWithLocale(<PartnersHero />);
      act(() => {
        vi.advanceTimersByTime(CHAIN_INTERVAL_MS);
      });
      expect(screen.getByTestId('chain-cell-2')).toHaveAttribute('data-state', 'active');
      expect(screen.getByTestId('chain-cell-1')).toHaveAttribute('data-state', 'reached');
      expect(screen.getByTestId('chain-caption')).toHaveTextContent(
        sr.partnersPage.hero.chain.captions['2'],
      );
    });

    it('initializes all 4 cells to active/reached under reduced motion (flush effect)', () => {
      mockMatchMedia(true);
      renderWithLocale(<PartnersHero />);
      // The reduced-motion jump runs in a post-mount `useEffect`, not the
      // `useState` initializer (see use-auto-advance.ts) -- flush it with an
      // empty `act`, same as use-auto-advance.test.ts.
      act(() => {});
      expect(screen.getByTestId('chain-cell-4')).toHaveAttribute('data-state', 'active');
      expect(screen.getByTestId('chain-cell-1')).toHaveAttribute('data-state', 'reached');
      expect(screen.getByTestId('chain-cell-2')).toHaveAttribute('data-state', 'reached');
      expect(screen.getByTestId('chain-cell-3')).toHaveAttribute('data-state', 'reached');
      expect(screen.getByTestId('chain-caption')).toHaveTextContent(
        sr.partnersPage.hero.chain.captions['4'],
      );
    });
  });
});

describe('HookSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
  });

  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders the cost list and outcome titles in "${locale}" without raw keys`, async () => {
      await i18n.changeLanguage(locale);
      renderWithLocale(<HookSection />);
      expect(screen.getByText(copy.partnersPage.hook.cost.items['1'])).toBeInTheDocument();
      expect(screen.getByText(copy.partnersPage.hook.outcomes.rows['1'].title)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }

  it('renders outcomes row 2 as the struck-through OUTCOME_BIN_VALUE constant (no i18n value key)', () => {
    renderWithLocale(<HookSection />);
    const value = screen.getByText(OUTCOME_BIN_VALUE);
    expect(value).toHaveClass('line-through');
  });

  it('carries the id="racun" anchor target used by the nav and hero ghost CTA', () => {
    const { container } = renderWithLocale(<HookSection />);
    expect(container.querySelector('#racun')).not.toBeNull();
  });

  it('mounts calculatorSlot inside the section, after the two-column grid', () => {
    const { container } = renderWithLocale(
      <HookSection calculatorSlot={<div data-testid="calc-slot">calc</div>} />,
    );
    const slot = screen.getByTestId('calc-slot');
    expect(container.querySelector('section#racun')).toContainElement(slot);
  });

  it('renders nothing extra when calculatorSlot is omitted', () => {
    renderWithLocale(<HookSection />);
    expect(screen.queryByTestId('calc-slot')).toBeNull();
  });
});

describe('Objection', () => {
  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders the question title and first item in "${locale}" without raw keys`, async () => {
      await i18n.changeLanguage(locale);
      renderWithLocale(<Objection />);
      expect(
        screen.getByRole('heading', { name: copy.partnersPage.objection.title }),
      ).toBeInTheDocument();
      expect(screen.getByText(copy.partnersPage.objection.items['1'].bold)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }

  it('carries the id="rizik" anchor target used by the nav and footer', async () => {
    await i18n.changeLanguage('sr');
    const { container } = renderWithLocale(<Objection />);
    expect(container.querySelector('#rizik')).not.toBeNull();
  });
});

describe('Benefits', () => {
  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders the title and all 3 item titles in "${locale}" without raw keys`, async () => {
      await i18n.changeLanguage(locale);
      renderWithLocale(<Benefits />);
      expect(screen.getByText(copy.partnersPage.benefits.title)).toBeInTheDocument();
      for (const key of ['1', '2', '3'] as const) {
        expect(screen.getByText(copy.partnersPage.benefits.items[key].title)).toBeInTheDocument();
      }
      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }
});

describe('Scarcity', () => {
  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders the title and CTA in "${locale}" without raw keys`, async () => {
      await i18n.changeLanguage(locale);
      renderWithLocale(<Scarcity />);
      expect(screen.getByText(copy.partnersPage.scarcity.title)).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: copy.partnersPage.scarcity.cta }),
      ).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }

  it('points the CTA at #probaj', async () => {
    await i18n.changeLanguage('sr');
    renderWithLocale(<Scarcity />);
    expect(screen.getByRole('link', { name: sr.partnersPage.scarcity.cta })).toHaveAttribute(
      'href',
      '#probaj',
    );
  });
});

describe('Conclusion', () => {
  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders the statement and CTA in "${locale}" without raw keys`, async () => {
      await i18n.changeLanguage(locale);
      renderWithLocale(<Conclusion />);
      expect(document.body.textContent).toContain(copy.partnersPage.conclusion.statementLine1);
      expect(
        screen.getByRole('link', { name: copy.partnersPage.conclusion.cta }),
      ).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }

  it('points the CTA at #probaj', async () => {
    await i18n.changeLanguage('sr');
    renderWithLocale(<Conclusion />);
    expect(screen.getByRole('link', { name: sr.partnersPage.conclusion.cta })).toHaveAttribute(
      'href',
      '#probaj',
    );
  });
});
