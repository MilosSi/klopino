import { CaretDown, GearSix } from '@phosphor-icons/react';
import type { StaffMeResponse } from '@so/contracts';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation } from 'react-router';
import klopinoMark from '../../assets/klopino-mark.png';
import { cn } from '../../lib/cn';
import { roleLabelKey } from '../../lib/role-label';
import { AvatarChip } from '../../ui/avatar-chip';
import { NAV_ITEMS, type NavItem } from './nav-items';

/**
 * Owner navigation on desktop: 248px sticky rail — mark + wordmark,
 * mono section label, nav with soft-terracotta active state, and the signed-in
 * user card pinned to the bottom.
 */
export function SidebarNav({ me }: { me: StaffMeResponse | undefined }) {
  const { t } = useTranslation('venue');
  const items = NAV_ITEMS.filter((item) => !item.chainOwnerOnly || me?.role === 'CHAIN_OWNER');

  return (
    <aside className="sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col border-r border-border bg-surface px-4 pb-5 pt-6 lg:flex">
      <div className="flex items-center gap-2.5 px-2.5 pb-6">
        <img src={klopinoMark} alt="" className="h-[30px] w-[30px]" />
        <span className="font-display text-[23px] font-bold tracking-tight text-primary-text">
          Klopino
        </span>
      </div>

      <p className="px-2.5 pb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
        {t('nav.overview')}
      </p>

      <nav className="flex flex-col gap-[3px]" aria-label={t('nav.overview')}>
        {items.map((item) =>
          item.children ? (
            <NavGroup key={item.to} item={item} />
          ) : (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-xl px-3.5 py-[11px] text-[15px]',
                  isActive
                    ? 'bg-primary/10 font-bold text-primary-text'
                    : 'font-medium text-ink hover:bg-surface-2',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <item.icon size={18} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" />
                  {t(item.key)}
                </>
              )}
            </NavLink>
          ),
        )}
      </nav>

      {me ? (
        <div className="mt-auto flex items-center gap-2 border-t border-border px-1.5 pt-4">
          <NavLink
            to="/venue/profile"
            aria-label={t('nav.profile')}
            className={({ isActive }) =>
              cn(
                'flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-1 transition-colors',
                isActive ? 'bg-primary/10' : 'hover:bg-surface-2',
              )
            }
          >
            <AvatarChip
              name={me.name}
              url={me.avatarUrl}
              className="h-[38px] w-[38px] rounded-[11px]"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink">{me.name}</span>
              <span className="block text-[12.5px] text-muted">{t(roleLabelKey(me.role))}</span>
            </span>
          </NavLink>
          {me.role !== 'VENUE_OWNER' && me.role !== 'VENUE_STAFF' ? (
            // Chain settings live behind the footer card (agreed entry point).
            <NavLink
              to="/venue/settings"
              aria-label={t('nav.settings')}
              title={t('nav.settings')}
              className={({ isActive }) =>
                cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-muted transition-colors hover:bg-surface-2 hover:text-ink',
                  isActive && 'bg-primary/10 text-primary-text',
                )
              }
            >
              <GearSix size={18} aria-hidden="true" />
            </NavLink>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}

/**
 * A non-navigable section that only expands to reveal sub-links (Izveštaji:
 * Finansijski izveštaj / Napomene). Auto-expands whenever navigation enters
 * the section (so a child route reached via redirect or deep link is always
 * revealed) — manual collapse is still possible while inside the section.
 */
function NavGroup({ item }: { item: NavItem }) {
  const { t } = useTranslation('venue');
  const { pathname } = useLocation();
  const inSection = pathname.startsWith(item.to);
  const [expanded, setExpanded] = useState(inSection);
  const [wasInSection, setWasInSection] = useState(inSection);
  if (inSection !== wasInSection) {
    setWasInSection(inSection);
    if (inSection) setExpanded(true); // entering the section always reveals the active child
  }
  const Icon = item.icon;
  const contentId = useId();

  return (
    <div>
      <button
        type="button"
        onClick={() => setExpanded((previous) => !previous)}
        aria-expanded={expanded}
        aria-controls={contentId}
        className={cn(
          'flex w-full items-center gap-3 rounded-xl px-3.5 py-[11px] text-[15px]',
          inSection ? 'font-bold text-primary-text' : 'font-medium text-ink hover:bg-surface-2',
        )}
      >
        <Icon size={18} weight={inSection ? 'fill' : 'regular'} aria-hidden="true" />
        {t(item.key)}
        <CaretDown
          size={13}
          aria-hidden="true"
          className={cn('ml-auto transition-transform', expanded ? 'rotate-180' : '')}
        />
      </button>
      {expanded ? (
        <div id={contentId}>
          {item.children?.map(({ to, end, key }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'ml-9 flex items-center rounded-xl px-3.5 py-[9px] text-[14px]',
                  isActive
                    ? 'bg-primary/10 font-bold text-primary-text'
                    : 'font-medium text-ink hover:bg-surface-2',
                )
              }
            >
              {t(key)}
            </NavLink>
          ))}
        </div>
      ) : null}
    </div>
  );
}
