import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import sr from '../i18n/locales/sr.json';
import { SiteNav } from './site-nav';

const LINKS = [
  { href: '/#kako', label: sr.homepage.nav.howItWorks },
  { href: '/#app', label: sr.homepage.nav.app },
  { href: '/#restorani', label: sr.homepage.nav.forVenues },
];
const CTA = { href: '/#kraj', label: sr.homepage.nav.cta };
const MENU_LABEL = sr.homepage.nav.menuLabel;
const LANGUAGE_LINKS = [
  { label: 'Srpski', short: 'SR', href: '/', active: true },
  { label: 'English', short: 'EN', href: '/en', active: false },
  { label: 'Русский', short: 'RU', href: '/ru', active: false },
];

function renderNav(props: Partial<React.ComponentProps<typeof SiteNav>> = {}) {
  return render(<SiteNav links={LINKS} cta={CTA} menuLabel={MENU_LABEL} {...props} />);
}

/** Resolves the mobile disclosure panel via the hamburger's aria-controls,
    the same way an assistive technology would. The panel is always mounted
    (grid-rows/opacity transition, animated open AND close — see
    site-nav.tsx) rather than conditionally rendered, so this never returns
    null; open/closed state is read from `aria-hidden`/`inert` instead of
    presence in the DOM. */
function getPanel(button: HTMLElement): HTMLElement {
  const id = button.getAttribute('aria-controls');
  const panel = id ? document.getElementById(id) : null;
  if (!panel) throw new Error('panel not found');
  return panel;
}

describe('SiteNav', () => {
  it('renders the given links pointing at their given hrefs', () => {
    renderNav();
    for (const link of LINKS) {
      expect(screen.getByRole('link', { name: link.label })).toHaveAttribute('href', link.href);
    }
  });

  it('renders the CTA pill pointing at the given href', () => {
    renderNav();
    expect(screen.getByRole('link', { name: CTA.label })).toHaveAttribute('href', CTA.href);
  });

  it('routes the logo link to the home route', () => {
    renderNav();
    // The logo image is alt="" (decorative) — the visible wordmark span is
    // the link's sole accessible name, so this must NOT match "Klopino Klopino".
    expect(screen.getByRole('link', { name: 'Klopino' })).toHaveAttribute('href', '/');
  });

  it('renders no badge when the prop is omitted (homepage variant)', () => {
    renderNav();
    expect(screen.queryByText('za partnere')).toBeNull();
  });

  it('renders the badge after the wordmark when given (e.g. /partneri variant)', () => {
    renderNav({ badge: 'za partnere' });
    expect(screen.getByText('za partnere')).toBeInTheDocument();
  });

  it('starts the mobile menu closed: panel hidden from the a11y tree and inert', () => {
    renderNav();
    const button = screen.getByRole('button', { name: MENU_LABEL });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    const panel = getPanel(button);
    expect(panel).toHaveAttribute('aria-hidden', 'true');
    expect(panel.getAttribute('style')).toContain('opacity: 0');
    // A closed-panel link must not be reachable — real assistive-tech and
    // keyboard behavior, not just an aria-hidden label on the wrapper.
    expect(within(panel).queryByRole('link', { name: LINKS[0].label })).toBeNull();
  });

  it('opens the panel and flips aria-expanded when the hamburger is clicked', () => {
    renderNav();
    const button = screen.getByRole('button', { name: MENU_LABEL });

    fireEvent.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'true');
    const panel = getPanel(button);
    expect(panel).toHaveAttribute('aria-hidden', 'false');
    expect(panel.getAttribute('style')).toContain('opacity: 1');
    expect(within(panel).getByRole('link', { name: LINKS[0].label })).toBeInTheDocument();
  });

  it('closes the panel when a link inside it is clicked', () => {
    renderNav();
    const button = screen.getByRole('button', { name: MENU_LABEL });
    fireEvent.click(button);
    const panel = getPanel(button);
    const panelLink = within(panel).getByRole('link', { name: LINKS[0].label });

    fireEvent.click(panelLink);

    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(getPanel(button)).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders no language links when the prop is omitted', () => {
    renderNav();
    expect(screen.queryByRole('link', { name: 'SR' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Srpski' })).toBeNull();
  });

  it('renders a two-letter code link for each languageLinks entry in the desktop row', () => {
    renderNav({ languageLinks: LANGUAGE_LINKS });
    expect(screen.getByRole('link', { name: 'SR' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'EN' })).toHaveAttribute('href', '/en');
    expect(screen.getByRole('link', { name: 'RU' })).toHaveAttribute('href', '/ru');
  });

  it('marks the active desktop language code with aria-current, others without it', () => {
    renderNav({ languageLinks: LANGUAGE_LINKS });
    expect(screen.getByRole('link', { name: 'SR' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: 'EN' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'RU' })).not.toHaveAttribute('aria-current');
  });

  it('renders the full endonym label for each languageLinks entry in the mobile panel', () => {
    renderNav({ languageLinks: LANGUAGE_LINKS });
    const button = screen.getByRole('button', { name: MENU_LABEL });
    fireEvent.click(button);
    const panel = getPanel(button);
    expect(within(panel).getByRole('link', { name: 'Srpski' })).toHaveAttribute('href', '/');
    expect(within(panel).getByRole('link', { name: 'English' })).toHaveAttribute('href', '/en');
    expect(within(panel).getByRole('link', { name: 'Русский' })).toHaveAttribute('href', '/ru');
  });

  it('marks the active mobile-panel language link with aria-current, others without it', () => {
    renderNav({ languageLinks: LANGUAGE_LINKS });
    const button = screen.getByRole('button', { name: MENU_LABEL });
    fireEvent.click(button);
    const panel = getPanel(button);
    expect(within(panel).getByRole('link', { name: 'Srpski' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(within(panel).getByRole('link', { name: 'English' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('closes the mobile panel when a language link inside it is clicked', () => {
    renderNav({ languageLinks: LANGUAGE_LINKS });
    const button = screen.getByRole('button', { name: MENU_LABEL });
    fireEvent.click(button);
    const panel = getPanel(button);
    const languageLink = within(panel).getByRole('link', { name: 'English' });

    fireEvent.click(languageLink);

    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(getPanel(button)).toHaveAttribute('aria-hidden', 'true');
  });
});
