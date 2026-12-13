import type { StaffListItem, StaffRole } from '@so/contracts';

export type StaffSortKey = 'name' | 'email' | 'role';

export interface StaffFilters {
  /** Matches name or email, case-insensitive, trimmed. */
  query: string;
  /** Keep only accounts actively assigned to this venue. */
  venueId: string | null;
  role: StaffRole | null;
}

/** Client-side filtering — the list is already scoped by the API. */
export function filterStaff(
  items: readonly StaffListItem[],
  filters: StaffFilters,
): StaffListItem[] {
  const query = filters.query.trim().toLowerCase();
  return items.filter((item) => {
    if (query.length > 0) {
      const haystack = `${item.name} ${item.email}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (filters.venueId !== null) {
      if (!item.venues.some((venue) => venue.id === filters.venueId)) return false;
    }
    if (filters.role !== null && item.role !== filters.role) return false;
    return true;
  });
}

// Authority order — owners surface above workers when sorting by role.
const ROLE_RANK: Record<StaffListItem['role'], number> = {
  ADMIN: 0,
  CHAIN_OWNER: 1,
  VENUE_OWNER: 2,
  VENUE_STAFF: 3,
};

/** Sort for the staff table; role sorts by rank with name as the tiebreak. */
export function sortStaff(
  items: readonly StaffListItem[],
  key: StaffSortKey,
  desc: boolean,
): StaffListItem[] {
  return [...items].sort((a, b) => {
    const cmp =
      key === 'role'
        ? ROLE_RANK[a.role] - ROLE_RANK[b.role] || a.name.localeCompare(b.name, 'sr')
        : a[key].localeCompare(b[key], 'sr');
    return desc ? -cmp : cmp;
  });
}
