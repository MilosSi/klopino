/**
 * The site footer — brand block, link columns, and the bottom bar. Shared between the
 * homepage and /partneri: this component takes no dependency on i18n or
 * route content -- callers (HomeFooter, the partners route) pass
 * already-translated columns/tagline/bottom-bar items, since the two pages
 * have different column sets and a different bottom-bar disclaimer line.
 *
 * A column item without `href` renders as plain text (`<span>`), not a link
 * -- for the store entries (the apps don't exist yet) and the
 * homepage's "Uslovi korišćenja" (no legal page yet).
 */
import type { ReactNode } from 'react';
import logo from '../images/klopino-znak-krem.png';

export interface FooterColumnItem {
  label: string;
  href?: string;
}

export interface FooterColumn {
  heading: string;
  items: FooterColumnItem[];
}

export interface SiteFooterProps {
  tagline: string;
  columns: FooterColumn[];
  bottomItems: string[];
}

function LinkColumn({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-[13px] font-mono text-[11px] uppercase tracking-[0.11em] text-footer-muted">
        {heading}
      </div>
      <div className="flex flex-col gap-[9px] text-[14.5px]">{children}</div>
    </div>
  );
}

function FooterLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="text-footer-text hover:text-dark-heading">
      {children}
    </a>
  );
}

export function SiteFooter({ tagline, columns, bottomItems }: SiteFooterProps) {
  // id="footer": anchor target for the homepage "Preuzmi aplikacije" CTA —
  // the Aplikacija column here is where the real store links will live once
  // the apps are published (O3).
  return (
    <footer id="footer" className="bg-ink-deep text-dark-body-2">
      <div
        className="mx-auto grid max-w-[1240px] gap-8"
        style={{
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          padding: 'clamp(42px,5vw,64px) clamp(24px,5vw,64px) 30px',
        }}
      >
        <div className="max-w-[340px]" style={{ gridColumn: '1 / -1' }}>
          <div className="flex items-center gap-2.5">
            <img src={logo} width={26} height={26} alt="" className="block" />
            <span className="font-display text-[19px] font-bold text-dark-heading">Klopino</span>
          </div>
          <p className="mt-3 font-display text-[15.5px] italic text-dark-body">{tagline}</p>
        </div>

        {columns.map((column, columnIndex) => (
          <LinkColumn key={`${columnIndex}-${column.heading}`} heading={column.heading}>
            {column.items.map((item, itemIndex) =>
              item.href ? (
                <FooterLink key={`${itemIndex}-${item.label}`} href={item.href}>
                  {item.label}
                </FooterLink>
              ) : (
                <span key={`${itemIndex}-${item.label}`} className="text-footer-muted">
                  {item.label}
                </span>
              ),
            )}
          </LinkColumn>
        ))}
      </div>

      <div className="mx-auto max-w-[1240px]" style={{ padding: '0 clamp(24px,5vw,64px) 36px' }}>
        <div className="flex flex-wrap justify-between gap-3.5 border-t border-[#2F2620] pt-[18px] font-mono text-[11px] uppercase tracking-[0.08em] text-footer-muted">
          {bottomItems.map((item, index) => (
            <span key={`${index}-${item}`}>{item}</span>
          ))}
        </div>
      </div>
    </footer>
  );
}
