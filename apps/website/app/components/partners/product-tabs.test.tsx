import { fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import en from '../../i18n/locales/en.json';
import ru from '../../i18n/locales/ru.json';
import {
  EXAMPLE_CODE,
  EXAMPLE_CODE_2,
  PANEL_OFFER_BAGS,
  PANEL_OFFER_TIME,
} from '../../config/partners-content';
import { ProductTabs } from './product-tabs';

const LOCALE_COPY = { sr, en, ru } as const;

const RAW_KEY_PATTERN = /\bpartnersPage\.[a-zA-Z]/;

function renderWithLocale(ui: React.ReactElement) {
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

describe('ProductTabs', () => {
  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders the title, tab labels and panel copy in "${locale}" without raw keys`, async () => {
      await i18n.changeLanguage(locale);
      renderWithLocale(<ProductTabs price={400} />);
      expect(screen.getByText(copy.partnersPage.product.title)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: copy.partnersPage.product.tabs['1'] }),
      ).toBeInTheDocument();
      expect(screen.getByText(copy.partnersPage.product.panel.title)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }

  describe('sr behavior', () => {
    beforeEach(async () => {
      await i18n.changeLanguage('sr');
    });

    it('carries the id="panel" anchor target used by the nav ("Kako radi")', () => {
      const { container } = renderWithLocale(<ProductTabs price={400} />);
      expect(container.querySelector('section#panel')).not.toBeNull();
    });

    it('defaults to tab 1: aria-pressed on tab 1, dim 0/0 stats, both rows Slobodno', () => {
      renderWithLocale(<ProductTabs price={400} />);
      expect(
        screen.getByRole('button', { name: sr.partnersPage.product.tabs['1'] }),
      ).toHaveAttribute('aria-pressed', 'true');
      expect(
        screen.getByRole('button', { name: sr.partnersPage.product.tabs['2'] }),
      ).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByTestId('panel-stat-reserved')).toHaveTextContent('0');
      expect(screen.getByTestId('panel-stat-collected')).toHaveTextContent('0');
      const rows = screen.getAllByText(sr.partnersPage.product.panel.statusFree);
      expect(rows).toHaveLength(2);
    });

    it('clicking tab 3 moves aria-pressed, sets Preuzeto=1 (collected) and marks row 1 collected', () => {
      renderWithLocale(<ProductTabs price={400} />);
      fireEvent.click(screen.getByRole('button', { name: sr.partnersPage.product.tabs['3'] }));

      expect(
        screen.getByRole('button', { name: sr.partnersPage.product.tabs['3'] }),
      ).toHaveAttribute('aria-pressed', 'true');
      expect(
        screen.getByRole('button', { name: sr.partnersPage.product.tabs['1'] }),
      ).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByTestId('panel-stat-reserved')).toHaveTextContent('2');
      expect(screen.getByTestId('panel-stat-collected')).toHaveTextContent('1');
      expect(screen.getByTestId('panel-row-1-status')).toHaveTextContent(
        sr.partnersPage.product.panel.statusCollected.replace('{{time}}', '19:38'),
      );
      expect(screen.getByTestId('panel-row-2-status')).toHaveTextContent(
        sr.partnersPage.product.panel.statusWaiting,
      );
    });

    it('clicking tab 2 sets Rezervisano=2, Preuzeto=0, both rows non-free', () => {
      renderWithLocale(<ProductTabs price={400} />);
      fireEvent.click(screen.getByRole('button', { name: sr.partnersPage.product.tabs['2'] }));

      expect(screen.getByTestId('panel-stat-reserved')).toHaveTextContent('2');
      expect(screen.getByTestId('panel-stat-collected')).toHaveTextContent('0');
      expect(screen.getByTestId('panel-row-1-status')).toHaveTextContent(
        sr.partnersPage.product.panel.statusReserved,
      );
      expect(screen.getByTestId('panel-row-2-status')).toHaveTextContent(
        sr.partnersPage.product.panel.statusWaiting,
      );
    });

    it('renders the example reservation codes and the offer bags/window constants', () => {
      renderWithLocale(<ProductTabs price={400} />);
      expect(screen.getByText(EXAMPLE_CODE)).toBeInTheDocument();
      expect(screen.getByText(EXAMPLE_CODE_2)).toBeInTheDocument();
      expect(screen.getByTestId('panel-offer-bags')).toHaveTextContent(PANEL_OFFER_BAGS);
      expect(screen.getByTestId('panel-offer-window')).toHaveTextContent(PANEL_OFFER_TIME);
    });

    it('renders the calculator-selected price in the "Aktivna ponuda" card (cross-section coupling)', () => {
      renderWithLocale(<ProductTabs price={550} />);
      expect(screen.getByTestId('panel-offer-price')).toHaveTextContent('550 RSD');
    });

    it('shows the active step card content for the selected tab (user-driven, no timer)', () => {
      renderWithLocale(<ProductTabs price={400} />);
      expect(screen.getByText(sr.partnersPage.product.steps['1'].title)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: sr.partnersPage.product.tabs['2'] }));
      expect(screen.getByText(sr.partnersPage.product.steps['2'].title)).toBeInTheDocument();
    });
  });
});
