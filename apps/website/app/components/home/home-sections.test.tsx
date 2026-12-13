import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import en from '../../i18n/locales/en.json';
import ru from '../../i18n/locales/ru.json';
import { RECEIPT_QUANTITIES } from '../../config/home-content';
import { Hero } from './hero';
import { Ticker } from './ticker';
import { Problem } from './problem';
import { AppSection } from './app-section';
import { Collage } from './collage';
import { FinalCta } from './final-cta';

const LOCALE_COPY = { sr, en, ru } as const;

function renderWithLocale(ui: React.ReactElement) {
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

describe('Hero', () => {
  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders the three hard-broken title lines in "${locale}"`, async () => {
      await i18n.changeLanguage(locale);
      renderWithLocale(<Hero />);
      const heading = screen.getByRole('heading', { level: 1 });
      expect(heading).toHaveTextContent(copy.homepage.hero.titleLine1);
      expect(heading).toHaveTextContent(copy.homepage.hero.titleLine2);
      expect(heading).toHaveTextContent(copy.homepage.hero.titleLine3);
    });
  }

  beforeEach(async () => {
    await i18n.changeLanguage('sr');
  });

  it('renders the primary CTA linking to /partneri and the ghost CTA to the route-absolute anchor', () => {
    renderWithLocale(<Hero />);
    expect(screen.getByRole('link', { name: sr.homepage.hero.ctaPrimary })).toHaveAttribute(
      'href',
      '/partneri',
    );
    expect(
      screen.getByRole('link', { name: new RegExp(sr.homepage.hero.ctaSecondary) }),
    ).toHaveAttribute('href', '/#kako');
  });

  it('renders the app screenshot with its i18n alt text and the "Rezervisano" sticker', () => {
    renderWithLocale(<Hero />);
    expect(screen.getByAltText(sr.homepage.hero.phone.alt)).toBeInTheDocument();
    expect(screen.getByText(sr.homepage.hero.phone.stickerReserved)).toBeInTheDocument();
  });

  it('marks the floating icon decoration as aria-hidden and out of the tab order', () => {
    const { container } = renderWithLocale(<Hero />);
    const decoration = container.querySelector('#vrh > [aria-hidden="true"]');
    expect(decoration).not.toBeNull();
    expect(decoration).toHaveClass('pointer-events-none');
    expect(decoration?.querySelectorAll('svg').length).toBeGreaterThanOrEqual(14);
  });
});

describe('Ticker', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
  });

  it('renders each of the 5 items twice — a visible run and an aria-hidden duplicate', () => {
    renderWithLocale(<Ticker />);
    for (const item of Object.values(sr.homepage.ticker.items)) {
      expect(screen.getAllByText(item)).toHaveLength(2);
    }
  });

  it('marks the duplicate run as aria-hidden', () => {
    const { container } = renderWithLocale(<Ticker />);
    const hiddenRuns = container.querySelectorAll('[aria-hidden="true"]');
    expect(hiddenRuns).toHaveLength(1);
    expect(hiddenRuns[0]?.textContent).toContain(sr.homepage.ticker.items['1']);
  });

  it('applies the given ticker speed as the marquee animation duration', () => {
    const { container } = renderWithLocale(<Ticker tickerSpeed={12} />);
    const track = container.querySelector('[style*="animation"]');
    expect(track?.getAttribute('style')).toContain('12s');
  });

  it('renders nothing when show is false', () => {
    const { container } = renderWithLocale(<Ticker show={false} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('Problem', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
  });

  it('renders the four receipt items with their quantities', () => {
    renderWithLocale(<Problem />);
    const itemKeys = ['1', '2', '3', '4'] as const;
    itemKeys.forEach((key, index) => {
      expect(screen.getByText(sr.homepage.problem.receipt.items[key])).toBeInTheDocument();
      expect(screen.getByText(RECEIPT_QUANTITIES[index])).toBeInTheDocument();
    });
  });

  it('renders the "→ u kese" tally line (no longer struck through)', () => {
    renderWithLocale(<Problem />);
    const tally = screen.getByText(sr.homepage.problem.receipt.toBin);
    expect(tally).toBeInTheDocument();
    expect(tally).not.toHaveClass('line-through');
  });
});

describe('AppSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
  });

  it('renders all 4 benefit titles and texts', () => {
    renderWithLocale(<AppSection />);
    const keys = ['1', '2', '3', '4'] as const;
    for (const key of keys) {
      expect(screen.getByText(sr.homepage.appSection.benefits[key].title)).toBeInTheDocument();
      expect(screen.getByText(sr.homepage.appSection.benefits[key].text)).toBeInTheDocument();
    }
  });

  it('renders the app screenshot with its i18n alt text', () => {
    renderWithLocale(<AppSection />);
    expect(screen.getByAltText(sr.homepage.appSection.phone.alt)).toBeInTheDocument();
  });

  it('renders both phone stickers ("bez kartice" and "još 1 kesa")', () => {
    renderWithLocale(<AppSection />);
    expect(screen.getByText(sr.homepage.appSection.phone.stickerNoCard)).toBeInTheDocument();
    expect(screen.getByText(sr.homepage.appSection.phone.stickerLastBag)).toBeInTheDocument();
  });
});

describe('Collage', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
  });

  it('renders the four collage images with their i18n alt text', () => {
    renderWithLocale(<Collage />);
    const altKeys = ['1', '2', '3', '4'] as const;
    for (const key of altKeys) {
      expect(screen.getByRole('img', { name: sr.homepage.collage.alts[key] })).toBeInTheDocument();
    }
  });
});

describe('FinalCta', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
  });

  it('links the primary "download the apps" CTA to the footer anchor (future store links)', () => {
    renderWithLocale(<FinalCta />);
    expect(screen.getByRole('link', { name: sr.homepage.cta.primary })).toHaveAttribute(
      'href',
      '/#footer',
    );
  });

  it('links the ghost partner CTA to /partneri', () => {
    renderWithLocale(<FinalCta />);
    expect(screen.getByRole('link', { name: sr.homepage.cta.secondary })).toHaveAttribute(
      'href',
      '/partneri',
    );
  });

  it('carries the id="kraj" anchor target used by the nav and other CTAs', () => {
    const { container } = renderWithLocale(<FinalCta />);
    expect(container.querySelector('#kraj')).not.toBeNull();
  });
});

// SiteFooter lives in ../site-footer.tsx as a plain, prop-driven component
// (see site-footer.test.tsx). The homepage-specific translated wiring is
// tested in home-footer.test.tsx (HomeFooter, the i18n wrapper around SiteFooter).
