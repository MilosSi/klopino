import {
  CalendarCheck,
  ChartLineUp,
  ClipboardText,
  PushPin,
  Receipt,
  SquaresFour,
  Storefront,
  UsersThree,
  type Icon,
} from '@phosphor-icons/react';

/** The six manager sections — one source for sidebar + mobile drawer. */
export interface NavItem {
  readonly to: string;
  readonly end: boolean;
  readonly icon: Icon;
  readonly key: string;
  /** Sub-entries: the parent is NOT navigable, it only expands. */
  readonly children?: readonly NavItem[];
  /** Visible only to CHAIN_OWNER (cross-venue surfaces — permission matrix). */
  readonly chainOwnerOnly?: boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/venue', end: true, icon: SquaresFour, key: 'nav.overview' },
  {
    to: '/venue/performance',
    end: false,
    icon: ChartLineUp,
    key: 'nav.performance',
    chainOwnerOnly: true,
  },
  { to: '/venue/day', end: false, icon: CalendarCheck, key: 'nav.today' },
  { to: '/venue/locations', end: false, icon: Storefront, key: 'nav.locations' },
  { to: '/venue/offer', end: false, icon: ClipboardText, key: 'nav.offer' },
  {
    to: '/venue/reports',
    end: false,
    icon: Receipt,
    key: 'nav.reports',
    children: [
      { to: '/venue/reports/finance', end: false, icon: Receipt, key: 'nav.reportsFinance' },
      { to: '/venue/reports/notes', end: false, icon: PushPin, key: 'nav.reportsNotes' },
    ],
  },
  { to: '/venue/staff', end: false, icon: UsersThree, key: 'nav.staff' },
];
