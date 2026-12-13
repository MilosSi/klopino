import type { StaffMeResponse } from '@so/contracts';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, NavLink, Outlet } from 'react-router';
import klopinoMark from '../../assets/klopino-mark.png';
import { useAdminDisputeBadge } from '../../lib/admin-overview';
import { useLogout, useStaffMe } from '../../lib/auth';
import { cn } from '../../lib/cn';
import { localeTag } from '../../lib/format';
import { initials } from '../../lib/initials';
import { ThemeToggle } from '../../ui/theme-toggle';
import { Wordmark } from '../../ui/wordmark';
import {
  BuyersIcon,
  DisputesIcon,
  InvoicesIcon,
  LogoutIcon,
  OverviewIcon,
  StaffIcon,
  VenuesIcon,
} from './icons';

interface NavItem {
  to: string;
  end?: boolean;
  key: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  /** Sporovi carry the open-dispute count — the admin's working inbox. */
  badge?: boolean;
}

const NAV: readonly NavItem[] = [
  { to: '/admin', end: true, key: 'nav.overview', icon: OverviewIcon },
  { to: '/admin/disputes', key: 'nav.disputes', icon: DisputesIcon, badge: true },
  { to: '/admin/venues', key: 'nav.venues', icon: VenuesIcon },
  { to: '/admin/buyers', key: 'nav.buyers', icon: BuyersIcon },
  { to: '/admin/invoices', key: 'nav.invoices', icon: InvoicesIcon },
  { to: '/admin/staff', key: 'nav.staff', icon: StaffIcon },
];

/**
 * /admin area guard + shell. The role probe is `GET /users/me`: while loading
 * a spinner; not logged in → login; logged in but NOT ADMIN → the venue area
 * (no hint that /admin exists beyond this redirect). The API guards remain
 * the source of truth — this only decides what to render.
 */
export function AdminShell() {
  const { t } = useTranslation('admin');
  const me = useStaffMe();

  if (me.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-muted">
        <span
          className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary"
          role="status"
          aria-label={t('shell.loading')}
        />
      </div>
    );
  }
  if (me.isError || !me.data) return <Navigate to="/login" replace />;
  if (me.data.role !== 'ADMIN') return <Navigate to="/venue" replace />;

  return <AdminLayout me={me.data} />;
}

/**
 * The admin shell: 248px light sidebar on lg+, a 72px icon rail
 * below that, and a 60px topbar with global search + date + theme toggle.
 * Dispute-badge counts come from the envelope's `openCount` (cheap
 * `pageSize=1` query shared with the Sporovi CTA via the query cache).
 */
function AdminLayout({ me }: { me: StaffMeResponse }) {
  const { t, i18n } = useTranslation('admin');
  const logout = useLogout();
  const disputes = useAdminDisputeBadge();
  const openCount = disputes.data?.openCount ?? 0;

  const dateLabel = new Intl.DateTimeFormat(localeTag(i18n.language), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  return (
    <div className="admin-scope flex min-h-screen bg-bg">
      {/* Sidebar — lg and up. */}
      <aside className="sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col gap-[3px] border-r border-border bg-surface px-3.5 pb-4 pt-[22px] lg:flex">
        <div className="flex items-center gap-[9px] px-2.5 pb-[22px] pt-1">
          <img src={klopinoMark} alt="" className="block h-7 w-7" />
          <Wordmark className="text-[21px] tracking-[-0.01em]" />
          <span className="rounded-[6px] border border-border bg-surface-2 px-1.5 py-[3px] font-mono text-[9.5px] font-bold uppercase tracking-[0.12em] text-muted">
            {t('shell.adminBadge')}
          </span>
        </div>
        <p className="px-3 pb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted opacity-75">
          {t('shell.navLabel')}
        </p>
        <nav aria-label={t('shell.navLabel')} className="flex flex-col gap-[3px]">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-[11px] rounded-xl px-3 py-2.5 text-[14.5px]',
                  isActive ? 'bg-tint font-bold text-tint-ink' : 'font-medium text-muted',
                )
              }
            >
              <item.icon />
              <span>{t(item.key)}</span>
              {item.badge && openCount > 0 ? (
                <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1.5 text-[11.5px] font-bold tabular-nums text-white dark:text-[#2a1a15]">
                  {openCount}
                </span>
              ) : null}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-2.5 border-t border-border pt-4">
          <div className="flex items-center gap-2.5 px-1">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-tint font-display text-sm font-bold text-tint-ink">
              {initials(me.name)}
            </span>
            <span className="min-w-0 leading-[1.25]">
              <span className="block truncate text-[13.5px] font-semibold text-ink">{me.name}</span>
              <span className="block font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                {t('shell.platform')}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => logout.mutate()}
            className="flex items-center justify-center gap-2 rounded-[11px] border border-border px-3 py-[9px] text-[13.5px] font-semibold text-muted"
          >
            <LogoutIcon />
            {t('shell.logout')}
          </button>
        </div>
      </aside>

      {/* Tablet rail — below lg. */}
      <aside className="sticky top-0 flex h-screen w-[72px] shrink-0 flex-col items-center gap-1.5 border-r border-border bg-surface pb-4 pt-5 lg:hidden">
        <img src={klopinoMark} alt="" className="mb-[18px] block h-7 w-7" />
        <nav aria-label={t('shell.navLabel')} className="flex flex-col items-center gap-1.5">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              aria-label={t(item.key)}
              title={t(item.key)}
              className={({ isActive }) =>
                cn(
                  'relative flex h-11 w-11 items-center justify-center rounded-[13px]',
                  isActive ? 'bg-tint text-tint-ink' : 'text-muted',
                )
              }
            >
              <item.icon />
              {item.badge && openCount > 0 ? (
                <span className="absolute right-0.5 top-0.5 inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-danger px-1 text-[10.5px] font-bold text-white dark:text-[#2a1a15]">
                  {openCount}
                </span>
              ) : null}
            </NavLink>
          ))}
        </nav>
        <span className="mt-auto flex h-9 w-9 items-center justify-center rounded-[11px] bg-tint font-display text-[13px] font-bold text-tint-ink">
          {initials(me.name)}
        </span>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar 60px: date + theme toggle right. No global search —
            call (2026-07-27): search/filters belong to each page, next to the
            table they act on, so the mockup's topbar search was dropped. */}
        <header className="flex h-[60px] shrink-0 items-center justify-end gap-5 border-b border-border bg-surface px-[26px]">
          <div className="flex shrink-0 items-center gap-3">
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
              {dateLabel}
            </span>
            <ThemeToggle
              iconSize={17}
              className="h-[38px] w-[38px] rounded-[11px] border border-border bg-bg p-0 text-muted"
            />
          </div>
        </header>

        <main className="min-w-0 flex-1">
          <div className="flex flex-col gap-[18px] px-8 pb-9 pt-[26px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
