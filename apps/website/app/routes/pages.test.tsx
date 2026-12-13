import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { CONTACT_EMAIL } from '../config/site';
import sr from '../i18n/locales/sr.json';
import en from '../i18n/locales/en.json';
import ru from '../i18n/locales/ru.json';
import Home, { meta as homeMeta } from './home';
import Partners, { meta as partnersMeta } from './partners';

function renderPage(ui: React.ReactElement) {
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

const LOCALE_COPY = { sr, en, ru } as const;

// Every string on both pages lives under "homepage.*"/"partnersPage.*".
const RAW_KEY_PATTERN = /\bpartnersPage\.[a-zA-Z]|\bhomepage\.[a-z]/;

// `meta({ params })` is the only field the route `meta` exports read (see
// home.tsx/partners.tsx), but react-router's generated `Route.MetaArgs` also
// requires `loaderData`/`location`/`matches`/`error`, which aren't meaningful
// to fabricate in a unit test. `unknown` (not `any`) documents that this test
// double is deliberately partial.
type RouteMeta = (args: { params: { locale?: string } }) => unknown;
function callMeta(fn: typeof homeMeta | typeof partnersMeta, locale: string | undefined) {
  return (fn as unknown as RouteMeta)({ params: { locale } });
}

describe('Home', () => {
  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders all "${locale}" section copy without raw i18n keys`, async () => {
      await i18n.changeLanguage(locale);
      renderPage(<Home />);

      const heading = screen.getByRole('heading', { level: 1 });
      expect(heading).toHaveTextContent(copy.homepage.hero.titleLine1);
      expect(heading).toHaveTextContent(copy.homepage.hero.titleLine2);
      expect(heading).toHaveTextContent(copy.homepage.hero.titleLine3);

      // One string per major section, in mount order. The problem H2 splits
      // its two lines with a <br/>, so titleLine1 isn't any single element's
      // whole text content -- check the rendered body text instead.
      expect(document.body.textContent).toContain(copy.homepage.problem.titleLine1);
      expect(screen.getByTestId('story-panel-title')).toHaveTextContent(
        copy.homepage.story.steps['1'].title,
      );
      expect(screen.getByText(copy.homepage.appSection.title)).toBeInTheDocument();
      expect(screen.getByText(copy.homepage.venues.title)).toBeInTheDocument();
      expect(screen.getByText(copy.homepage.cta.title)).toBeInTheDocument();
      expect(screen.getByText(copy.homepage.footer.tagline)).toBeInTheDocument();

      // "Kako radi" appears in both the nav and the footer's Proizvod
      // column -- getAllByText, not getByText.
      expect(screen.getAllByText(copy.homepage.nav.howItWorks).length).toBeGreaterThan(0);
      // Ticker renders each item twice (visible run + aria-hidden duplicate).
      expect(screen.getAllByText(copy.homepage.ticker.items['1']).length).toBeGreaterThan(0);

      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }

  describe('meta', () => {
    for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
      it(`resolves the "${locale}" homepage.meta.* title + description`, () => {
        const localeParam = locale === 'sr' ? undefined : locale;
        // OG/Twitter tags are asserted in detail in seo.test.tsx -- this test
        // only checks that the route wires locale -> title/description
        // correctly, so it doesn't duplicate/pin the full tag list here.
        expect(callMeta(homeMeta, localeParam)).toEqual(
          expect.arrayContaining([
            { title: copy.homepage.meta.title },
            { name: 'description', content: copy.homepage.meta.description },
          ]),
        );
      });
    }
  });
});

describe('Partners', () => {
  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders the "${locale}" H1 + one string per major section, without raw i18n keys`, async () => {
      await i18n.changeLanguage(locale);
      renderPage(<Partners />);

      const heading = screen.getByRole('heading', { level: 1 });
      expect(heading).toHaveTextContent(copy.partnersPage.hero.titleLine1);
      expect(heading).toHaveTextContent(copy.partnersPage.hero.titleLine2);

      // One string per major section, in mount order.
      expect(screen.getByText(copy.partnersPage.hook.lead)).toBeInTheDocument();
      expect(screen.getByText(copy.partnersPage.journey.quote)).toBeInTheDocument();
      expect(screen.getByText(copy.partnersPage.product.panel.title)).toBeInTheDocument();
      expect(screen.getByText(copy.partnersPage.objection.lead)).toBeInTheDocument();
      expect(screen.getByText(copy.partnersPage.benefits.items['1'].title)).toBeInTheDocument();
      expect(screen.getByText(copy.partnersPage.scarcity.body)).toBeInTheDocument();
      expect(screen.getByText(copy.partnersPage.apply.lead)).toBeInTheDocument();
      // The conclusion statement splits its two lines with a <br/>, so
      // titleLine1 isn't any single element's whole text content -- check
      // the rendered body text instead (same pattern as Home's problem H2).
      expect(document.body.textContent).toContain(copy.partnersPage.conclusion.statementLine1);
      expect(screen.getByText(copy.partnersPage.footer.tagline)).toBeInTheDocument();

      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }

  describe('meta', () => {
    for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
      it(`resolves the "${locale}" partnersPage.meta.* title + description`, () => {
        const localeParam = locale === 'sr' ? undefined : locale;
        // OG/Twitter tags are asserted in detail in seo.test.tsx -- this test
        // only checks that the route wires locale -> title/description
        // correctly, so it doesn't duplicate/pin the full tag list here.
        expect(callMeta(partnersMeta, localeParam)).toEqual(
          expect.arrayContaining([
            { title: copy.partnersPage.meta.title },
            { name: 'description', content: copy.partnersPage.meta.description },
          ]),
        );
      });
    }
  });

  describe('mail-alternative link', () => {
    beforeEach(async () => {
      await i18n.changeLanguage('sr');
    });

    it('mailtos every visible contact-address link (apply section + footer) at CONTACT_EMAIL', () => {
      renderPage(<Partners />);
      // Both the apply section's mail-alternative line and the footer's
      // Kontakt column render CONTACT_EMAIL as link text -- assert every
      // instance mailtos correctly rather than picking one.
      const links = screen.getAllByRole('link', { name: CONTACT_EMAIL });
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        expect(link).toHaveAttribute('href', `mailto:${CONTACT_EMAIL}`);
      }
    });
  });
});
