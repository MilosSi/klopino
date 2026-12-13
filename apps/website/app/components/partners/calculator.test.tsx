import { fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import en from '../../i18n/locales/en.json';
import ru from '../../i18n/locales/ru.json';
import { CALC_DEFAULT_BAGS, CALC_DEFAULT_PRICE, CALC_PRICES } from '../../config/partners-content';
import { Calculator } from './calculator';

const LOCALE_COPY = { sr, en, ru } as const;

// Same guard as partners-sections.test.tsx: a raw i18n key leaking into
// rendered output (missing translation falling back to the literal key).
const RAW_KEY_PATTERN = /\bpartnersPage\.[a-zA-Z]/;

function renderWithLocale(ui: React.ReactElement) {
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

describe('Calculator', () => {
  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders the calculator copy in "${locale}" without raw keys`, async () => {
      await i18n.changeLanguage(locale);
      renderWithLocale(<Calculator />);
      expect(screen.getByText(copy.partnersPage.hook.calculator.title)).toBeInTheDocument();
      expect(screen.getByText(copy.partnersPage.hook.calculator.disclaimer)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }

  describe('sr behavior', () => {
    beforeEach(async () => {
      await i18n.changeLanguage('sr');
    });

    it(`defaults to ${CALC_DEFAULT_BAGS} bags × ${CALC_DEFAULT_PRICE} RSD = 48.000 formatted sr-RS`, () => {
      renderWithLocale(<Calculator />);
      expect(screen.getByTestId('calc-figure')).toHaveTextContent('48.000');
    });

    it('moving the slider recomputes the figure (10 bags × 400 RSD × 30 = 120.000)', () => {
      renderWithLocale(<Calculator />);
      const slider = screen.getByRole('slider');
      fireEvent.change(slider, { target: { value: '10' } });
      expect(screen.getByTestId('calc-figure')).toHaveTextContent('120.000');
    });

    it('has a proper accessible label on the slider', () => {
      renderWithLocale(<Calculator />);
      const slider = screen.getByRole('slider');
      expect(slider).toHaveAccessibleName(sr.partnersPage.hook.calculator.bagsLabel);
    });

    it('renders the three price chips as real toggle buttons, 400 RSD active by default', () => {
      renderWithLocale(<Calculator />);
      for (const price of CALC_PRICES) {
        const chip = screen.getByRole('button', { name: `${price} RSD` });
        expect(chip).toHaveAttribute('aria-pressed', String(price === CALC_DEFAULT_PRICE));
      }
    });

    it('clicking a price chip toggles aria-pressed and recomputes the figure (4×30×550 = 66.000)', () => {
      renderWithLocale(<Calculator />);
      fireEvent.click(screen.getByRole('button', { name: '550 RSD' }));
      expect(screen.getByRole('button', { name: '550 RSD' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(screen.getByRole('button', { name: '400 RSD' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      expect(screen.getByTestId('calc-figure')).toHaveTextContent('66.000');
    });

    it('calls onPriceChange with the newly selected price', () => {
      const onPriceChange = vi.fn();
      renderWithLocale(<Calculator onPriceChange={onPriceChange} />);
      fireEvent.click(screen.getByRole('button', { name: '300 RSD' }));
      expect(onPriceChange).toHaveBeenCalledWith(300);
    });

    it('shows the "Kese mesečno" and "do N ljudi" rows derived from the bag count', () => {
      renderWithLocale(<Calculator />);
      expect(screen.getByTestId('calc-row-bags')).toHaveTextContent(String(CALC_DEFAULT_BAGS * 30));
      expect(screen.getByTestId('calc-row-people')).toHaveTextContent(
        String(CALC_DEFAULT_BAGS * 30),
      );
    });

    it('gives the slider a plural-correct aria-valuetext ("few" at 4, "one" at 1)', () => {
      renderWithLocale(<Calculator />);
      const slider = screen.getByRole('slider');
      // Default is 4 bags -- sr's "few" category (2-4): "4 kese".
      expect(slider).toHaveAttribute('aria-valuetext', '4 kese');
      fireEvent.change(slider, { target: { value: '1' } });
      // sr's "one" category: "1 kesa".
      expect(slider).toHaveAttribute('aria-valuetext', '1 kesa');
    });
  });

  it('formats the figure en-GB (comma thousands separator) when the en locale is active', async () => {
    await i18n.changeLanguage('en');
    renderWithLocale(<Calculator />);
    expect(screen.getByTestId('calc-figure')).toHaveTextContent('48,000');
  });

  it('formats the figure ru-RU (non-breaking-space thousands separator) when the ru locale is active', async () => {
    await i18n.changeLanguage('ru');
    renderWithLocale(<Calculator />);
    expect(screen.getByTestId('calc-figure')).toHaveTextContent('48 000');
  });
});
