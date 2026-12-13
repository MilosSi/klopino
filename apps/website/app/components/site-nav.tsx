/**
 * Sticky site navigation. Terracotta bar directly on the terracotta hero, so it reads as
 * one field until the page scrolls past it. Desktop (>=640px) shows the
 * links + CTA inline; below 640px they collapse behind a hamburger button
 * that discloses a full-width terracotta panel — an in-flow disclosure, not
 * a modal, so no focus trap is needed.
 *
 * Shared between the homepage and /partneri: this component takes no
 * dependency on i18n or route content -- callers (HomeNav, the partners
 * route) pass already-translated strings, so the same bar can render either
 * page's link set/CTA/badge without this file knowing which page it is on.
 */
import { Fragment, useState } from 'react';
import { Wave } from './wave';
import { PillLink } from './pill-link';
import logo from '../images/klopino-znak-krem.png';

const PANEL_ID = 'site-nav-panel';

export interface SiteNavLink {
  href: string;
  label: string;
}

/**
 * A locale entry in the language switcher (moved here from the footer --
 * see site-footer.tsx). `label` is the full endonym (used in the mobile
 * panel), `short` is the two-letter code (used in the compact desktop row,
 * e.g. "SR"/"EN"/"RU") -- callers derive both from `LOCALE_LABELS`/the
 * locale code itself rather than this component slicing `label`, so it
 * stays free of any locale-specific string logic.
 */
export interface LanguageLink {
  label: string;
  short: string;
  href: string;
  active: boolean;
}

export interface SiteNavProps {
  links: SiteNavLink[];
  cta: SiteNavLink;
  /**
   * The Mono divider badge distinguishing a variant from the consumer
   * homepage ("za partnere" -- 11px, 0.11em, uppercase,
   * `#F2CDAF`, `padding-left: 9px`, `border-left: 1px solid
   * rgba(253,239,230,0.32)"). Omitted entirely on the homepage.
   */
  badge?: string;
  /** Accessible name for the mobile hamburger button. */
  menuLabel: string;
  /** Optional language switcher (sr/en/ru) -- omitted callers get no row. */
  languageLinks?: LanguageLink[];
}

function HamburgerIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

export function SiteNav({ links, cta, badge, menuLabel, languageLinks }: SiteNavProps) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <header className="sticky top-0 z-[60] bg-[rgba(199,87,47,0.96)] backdrop-blur-[10px]">
      <nav className="mx-auto flex max-w-[1320px] items-center gap-[clamp(16px,3vw,40px)] px-[clamp(20px,4vw,44px)] py-[13px]">
        <div className="flex flex-none items-center">
          <a href="/" className="flex items-center gap-2.5">
            {/* alt="" — the adjacent "Klopino" wordmark already carries the
                link's accessible name; a repeated alt would read it twice. */}
            <img src={logo} width={28} height={28} alt="" className="block" />
            <span className="font-display text-xl font-bold tracking-[-0.01em] text-[#FDEFE6]">
              Klopino
            </span>
          </a>
          {badge ? (
            <span className="ml-2.5 border-l border-[rgba(253,239,230,0.32)] pl-[9px] font-mono text-[11px] uppercase tracking-[0.11em] text-[#F2CDAF]">
              {badge}
            </span>
          ) : null}
        </div>

        <div className="ml-auto hidden flex-wrap items-center justify-end gap-[clamp(14px,2vw,28px)] sm:flex">
          {links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-[14.5px] font-medium text-[rgba(253,239,230,0.86)] hover:text-white"
            >
              {link.label}
            </a>
          ))}
          {languageLinks && languageLinks.length > 0 ? (
            <div className="flex flex-none items-center gap-2 font-mono text-[11px] uppercase tracking-[0.11em]">
              {languageLinks.map((link, index) => (
                <Fragment key={link.href}>
                  {index > 0 ? (
                    <span aria-hidden="true" className="text-[rgba(253,239,230,0.32)]">
                      ·
                    </span>
                  ) : null}
                  <a
                    href={link.href}
                    aria-current={link.active ? 'true' : undefined}
                    className={
                      link.active
                        ? 'text-[#FDEFE6]'
                        : 'text-[rgba(253,239,230,0.7)] hover:text-white'
                    }
                  >
                    {link.short}
                  </a>
                </Fragment>
              ))}
            </div>
          ) : null}
          <PillLink
            href={cta.href}
            variant="cream"
            className="h-10 flex-none px-[19px] text-[14.5px]"
          >
            {cta.label}
          </PillLink>
        </div>

        <button
          type="button"
          className="ml-auto inline-flex h-10 flex-none items-center gap-2 rounded-full bg-cream px-4 text-terracotta-dark sm:hidden"
          aria-label={menuLabel}
          aria-expanded={open}
          aria-controls={PANEL_ID}
          onClick={() => setOpen((value) => !value)}
        >
          <HamburgerIcon />
        </button>
      </nav>

      {/* Always mounted (not `{open && ...}`) so open AND close both animate
          -- a conditionally-rendered panel can only pop in/out instantly,
          there is nothing to transition on unmount. `grid-template-rows`
          0fr -> 1fr (not `height`) drives the open/close: it animates to/from
          the content's real height without knowing that height up front, no
          JS measurement or timers needed. `opacity` rides along for a fade.
          The inner div supplies `overflow-hidden` + `min-height: 0` so the
          content is actually clipped while its row is sized below its
          content height. `aria-expanded` on the button flips immediately
          (line ~92); `inert` here does the same for the panel itself, so a
          keyboard/AT user can never reach the closed panel's links mid-fade
          -- only the paint animates, not the a11y tree. Duration ~280ms ease
          per the design note; the `prefers-reduced-motion` catch-all in
          app.css already zeroes `transition-duration` globally (it sets
          `!important`, which beats this inline shorthand's duration), so
          reduced-motion users get an instant open/close with no separate
          override needed here. */}
      <div
        id={PANEL_ID}
        aria-hidden={!open}
        inert={!open}
        className="grid w-full bg-terracotta sm:hidden"
        style={{
          gridTemplateRows: open ? '1fr' : '0fr',
          opacity: open ? 1 : 0,
          transition: 'grid-template-rows .28s ease, opacity .28s ease',
        }}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="flex flex-col gap-5 px-[clamp(20px,4vw,44px)] py-8">
            {links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={close}
                className="font-display text-2xl font-semibold text-cream"
              >
                {link.label}
              </a>
            ))}
            <PillLink
              href={cta.href}
              variant="cream"
              onClick={close}
              className="h-[54px] w-fit px-[27px] text-base"
            >
              {cta.label}
            </PillLink>
            {languageLinks && languageLinks.length > 0 ? (
              <div className="flex flex-wrap items-center gap-4">
                {languageLinks.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    onClick={close}
                    aria-current={link.active ? 'true' : undefined}
                    className={
                      link.active
                        ? 'font-display text-base font-semibold text-cream'
                        : 'font-display text-base font-semibold text-[rgba(253,239,230,0.7)] hover:text-cream'
                    }
                  >
                    {link.label}
                  </a>
                ))}
              </div>
            ) : null}
          </div>
          <Wave variant="mini" fill="var(--color-cream)" className="block h-[26px] w-full" />
        </div>
      </div>
    </header>
  );
}
