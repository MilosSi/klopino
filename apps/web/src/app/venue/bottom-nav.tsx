import { GearSix, List, UserCircle, type Icon } from '@phosphor-icons/react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation } from 'react-router';
import { useStaffMe } from '../../lib/auth';
import { cn } from '../../lib/cn';
import { NAV_ITEMS, type NavItem } from './nav-items';

/** One drawer row — top-level and indented sub-links differ only in padding. */
function DrawerLink({
  to,
  end,
  icon: LinkIcon,
  labelKey,
  indented,
  onNavigate,
}: {
  to: string;
  end: boolean;
  icon: Icon;
  labelKey: string;
  indented: boolean;
  onNavigate: () => void;
}) {
  const { t } = useTranslation('venue');
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'flex min-h-11 items-center gap-3 rounded-xl py-[11px] text-[15px]',
          indented ? 'pl-8 pr-3.5' : 'px-3.5',
          isActive
            ? 'bg-primary/10 font-bold text-primary-text'
            : 'font-medium text-ink hover:bg-surface-2',
        )
      }
    >
      {({ isActive }) => (
        <>
          <LinkIcon size={19} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" />
          {t(labelKey)}
        </>
      )}
    </NavLink>
  );
}

/**
 * Owner navigation on phones. Six sections outgrew a fixed tab bar, so
 * the bar is now slim — the current section on the left, a „Meni" button in the
 * thumb corner — and the full section list lives in a slide-up drawer (Radix
 * Dialog: focus trap, Esc and overlay-close for free). Hidden on lg+ where the
 * sidebar takes over; rendered only for OWNER+ roles — a worker's whole app IS
 * the day screen.
 */
export function BottomNav() {
  const { t } = useTranslation('venue');
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const me = useStaffMe();

  // „Moj profil" rides the drawer for every non-staff role (the header avatar is
  // the STAFF entry — they never see this drawer). Chain settings ride it only
  // for the CHAIN_OWNER (the desktop entry is the sidebar footer gear — phones
  // have no sidebar).
  const items: readonly NavItem[] = [
    ...NAV_ITEMS.filter((item) => !item.chainOwnerOnly || me.data?.role === 'CHAIN_OWNER'),
    { to: '/venue/profile', end: false, icon: UserCircle, key: 'nav.profile' },
    ...(me.data?.role === 'CHAIN_OWNER'
      ? [{ to: '/venue/settings', end: false, icon: GearSix, key: 'nav.settings' } as const]
      : []),
  ];
  const active =
    items.find((item) => !item.end && location.pathname.startsWith(item.to)) ?? items[0];
  const ActiveIcon = active?.icon;

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      aria-label={t('nav.menu')}
    >
      <div className="mx-auto flex h-14 max-w-md items-center justify-between pl-4 pr-1.5">
        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-primary-text">
          {ActiveIcon ? <ActiveIcon size={19} weight="fill" aria-hidden="true" /> : null}
          <span className="truncate">{active ? t(active.key) : null}</span>
        </span>

        <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
          <DialogPrimitive.Trigger asChild>
            <button
              type="button"
              className="flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-ink hover:bg-surface-2"
            >
              <List size={20} aria-hidden="true" />
              {t('nav.menu')}
            </button>
          </DialogPrimitive.Trigger>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-ink/40 data-[state=closed]:animate-scrim-out data-[state=open]:animate-scrim-in motion-reduce:animate-none lg:hidden" />
            <DialogPrimitive.Content
              className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border-t border-border bg-surface px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 focus:outline-none data-[state=closed]:animate-sheet-out data-[state=open]:animate-sheet-in motion-reduce:animate-none lg:hidden"
              aria-describedby={undefined}
            >
              <DialogPrimitive.Title className="px-3.5 pb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                {t('nav.menu')}
              </DialogPrimitive.Title>
              <div className="flex flex-col gap-[3px]">
                {items.flatMap((item) =>
                  item.children
                    ? [
                        <p
                          key={item.to}
                          className="px-3.5 pb-1 pt-3 font-mono text-[11px] uppercase tracking-[0.09em] text-muted"
                        >
                          {t(item.key)}
                        </p>,
                        ...item.children.map(({ to, end, icon, key }) => (
                          <DrawerLink
                            key={to}
                            to={to}
                            end={end}
                            icon={icon}
                            labelKey={key}
                            indented
                            onNavigate={() => setOpen(false)}
                          />
                        )),
                      ]
                    : [
                        <DrawerLink
                          key={item.to}
                          to={item.to}
                          end={item.end}
                          icon={item.icon}
                          labelKey={item.key}
                          indented={false}
                          onNavigate={() => setOpen(false)}
                        />,
                      ],
                )}
              </div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      </div>
    </nav>
  );
}
