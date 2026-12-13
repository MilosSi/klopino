import { Storefront } from '@phosphor-icons/react';
import type { StaffMeResponse, VenueResponse } from '@so/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, Outlet, useOutletContext } from 'react-router';
import { useLogout, useStaffMe } from '../../lib/auth';
import { readStoredValue } from '../../lib/storage';
import { Button } from '../../ui/button';
import { LocaleSwitcher } from '../../ui/locale-switcher';
import { SelectMenu } from '../../ui/select-menu';
import { ThemeToggle } from '../../ui/theme-toggle';
import { Wordmark } from '../../ui/wordmark';
import { BottomNav } from './bottom-nav';
import { DayDashboard } from './day-dashboard';
import { OverviewPage } from './overview/overview-page';
import { ProfileButton } from './profile-button';
import { SidebarNav } from './sidebar-nav';

const ACTIVE_VENUE_KEY = 'klopino.activeVenueId';
const LEGACY_ACTIVE_VENUE_KEY = 'zalogaj.activeVenueId';

export interface VenueShellContext {
  venues: VenueResponse[];
  activeVenueId: string;
  /** undefined while the who-am-I probe is still in flight. */
  me: StaffMeResponse | undefined;
}

/** Shows the active venue's name, or a switcher when staff have more than one. */
function VenuePicker({
  venues,
  activeId,
  onChange,
}: {
  venues: VenueResponse[];
  activeId: string;
  onChange: (venueId: string) => void;
}) {
  const { t } = useTranslation('venue');

  if (venues.length <= 1) {
    return <span className="truncate text-sm font-medium text-ink">{venues[0]?.name ?? ''}</span>;
  }

  return (
    <SelectMenu
      value={activeId}
      onValueChange={onChange}
      ariaLabel={t('shell.venueSwitcher')}
      className="h-9 w-full max-w-64"
      options={venues.map((venue) => ({ value: venue.id, label: venue.name }))}
    />
  );
}

/**
 * Authenticated venue layout: top bar (wordmark + venue switcher + locale +
 * theme + logout), the routed section in the middle, and — for OWNER+ roles
 * only — the bottom nav (a worker's whole app is the day screen). The
 * session has already been verified by {@link RequireAuth}.
 */
export function VenueShell() {
  const { t } = useTranslation('venue');
  const venues = useOutletContext<VenueResponse[]>();
  const me = useStaffMe();
  const logout = useLogout();
  // "Where am I" — the venue context for Danas and as the default target of
  // manager actions. The PICK is state + localStorage; the EFFECTIVE id is
  // derived per render so a venue list that grows 0 → 1 after mount (a fresh
  // chain adding its first venue) is picked up without a reload.
  const [pickedId, setPickedId] = useState(
    () => readStoredValue(ACTIVE_VENUE_KEY, LEGACY_ACTIVE_VENUE_KEY) ?? '',
  );
  const activeId = venues.some((venue) => venue.id === pickedId) ? pickedId : (venues[0]?.id ?? '');
  const pickVenue = (venueId: string) => {
    setPickedId(venueId);
    localStorage.setItem(ACTIVE_VENUE_KEY, venueId);
  };

  const showNav = me.data !== undefined && me.data.role !== 'VENUE_STAFF';
  const context: VenueShellContext = {
    venues,
    activeVenueId: activeId,
    me: me.data,
  };

  return (
    <div className="flex min-h-screen bg-bg text-ink">
      {showNav ? <SidebarNav me={me.data} /> : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-bg px-4 py-2.5 lg:px-10 lg:py-3">
          <Wordmark
            className={showNav ? 'order-1 shrink-0 text-lg lg:hidden' : 'order-1 shrink-0 text-lg'}
          />
          <div className="order-2 ml-auto flex shrink-0 items-center gap-1 lg:order-3">
            <LocaleSwitcher />
            <ThemeToggle />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
            >
              {logout.isPending ? t('shell.loggingOut') : t('shell.logout')}
            </Button>
            {me.data !== undefined ? <ProfileButton me={me.data} /> : null}
          </div>
          {/* On phones the venue picker wraps to its own full-width row. */}
          <div className="order-3 flex w-full min-w-0 items-center gap-2 lg:order-2 lg:w-auto lg:flex-1">
            {showNav ? (
              <Storefront
                size={17}
                aria-hidden="true"
                className="hidden shrink-0 text-primary-text lg:block"
              />
            ) : null}
            <VenuePicker venues={venues} activeId={activeId} onChange={pickVenue} />
          </div>
        </header>

        <main
          className={
            showNav
              ? 'flex-1 px-4 py-4 pb-24 lg:px-10 lg:pb-16 lg:pt-[30px]'
              : 'flex-1 px-4 py-4 pb-10 lg:px-10 lg:pb-14 lg:pt-[26px]'
          }
        >
          <div
            className={showNav ? 'mx-auto w-full max-w-[1760px]' : 'mx-auto w-full max-w-[1440px]'}
          >
            <Outlet context={context} />
          </div>
        </main>
      </div>

      {showNav ? <BottomNav /> : null}
    </div>
  );
}

/**
 * The empty-state body for DayRoute — a title + text, and (only when `cta` is
 * given) a primary-styled link. Owners get a path forward (add a venue);
 * VENUE_STAFF with no assignment get no CTA — /venue/locations is
 * owner-only, so a link there would just bounce them back.
 */
function EmptyDayState({
  title,
  text,
  cta,
}: {
  title: string;
  text: string;
  cta?: { label: string; to: string };
}) {
  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col items-center gap-3 py-16 text-center">
      <h1 className="font-display text-[24px] font-semibold text-ink">{title}</h1>
      <p className="text-[15px] text-muted">{text}</p>
      {cta ? (
        <Link
          to={cta.to}
          className="inline-flex h-11 items-center rounded-md bg-primary-strong px-4 text-sm font-semibold text-on-primary transition-opacity hover:opacity-90"
        >
          {cta.label}
        </Link>
      ) : null}
    </div>
  );
}

/** The day screen for the active venue (index for STAFF; /venue/day for owners). */
export function DayRoute() {
  const { t } = useTranslation('venue');
  const { activeVenueId, venues, me } = useOutletContext<VenueShellContext>();
  if (!activeVenueId) {
    // Who-am-I probe still in flight — render nothing rather than flash the
    // wrong copy (owner vs. staff) before the role is known.
    if (me === undefined) return null;
    if (me.role === 'VENUE_STAFF') {
      // Not the staffer's fault — no assignment yet. Nothing for them to do
      // here; the owner has to add them to a venue.
      return <EmptyDayState title={t('day.noAssignmentTitle')} text={t('day.noAssignmentText')} />;
    }
    // A fresh chain with zero venues — offer the path forward, never a blank page.
    return (
      <EmptyDayState
        title={t('day.noVenuesTitle')}
        text={t('day.noVenuesText')}
        cta={{ label: t('day.noVenuesCta'), to: '/venue/locations' }}
      />
    );
  }
  return (
    <div className="mx-auto w-full max-w-[1440px]">
      {/* key remounts the day on venue switch: no stale panel state. */}
      <DayDashboard key={activeVenueId} venueId={activeVenueId} venues={venues} />
    </div>
  );
}

/** Landing by role: owners open the manager Pregled, a worker the day. */
export function RoleLanding() {
  const context = useOutletContext<VenueShellContext>();
  if (context.me === undefined) return null;
  return context.me.role === 'VENUE_STAFF' ? <DayRoute /> : <OverviewPage />;
}

/**
 * Gate for OWNER+ sections. While the who-am-I probe is in flight nothing is
 * rendered (no premature bounce); a worker is sent back to the day screen.
 * The API guards stay the source of truth — this only shapes navigation.
 */
export function RequireOwner() {
  const context = useOutletContext<VenueShellContext>();
  if (context.me === undefined) return null;
  if (context.me.role === 'VENUE_STAFF') return <Navigate to="/venue" replace />;
  return <Outlet context={context} />;
}
