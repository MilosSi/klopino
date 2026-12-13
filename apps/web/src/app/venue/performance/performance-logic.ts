import type { VenuePerformanceRow } from '@so/contracts';

export type PerformanceSortKey =
  | 'name'
  | 'published'
  | 'sold'
  | 'sellThroughRate'
  | 'diffFromChainPp'
  | 'revenue';

export interface PerformanceSort {
  readonly key: PerformanceSortKey;
  readonly desc: boolean;
}

/** Name search (case-insensitive substring) + optional NEEDS_ATTENTION-only filter. */
export function filterVenues(
  rows: readonly VenuePerformanceRow[],
  search: string,
  attentionOnly: boolean,
): VenuePerformanceRow[] {
  const needle = search.trim().toLocaleLowerCase('sr');
  return rows.filter(
    (row) =>
      (!attentionOnly || row.status === 'NEEDS_ATTENTION') &&
      (needle === '' || row.name.toLocaleLowerCase('sr').includes(needle)),
  );
}

/** Numeric sort with nulls ALWAYS last (a venue without data never tops a ranking); sr-collated names as tiebreak. */
export function sortVenues(
  rows: readonly VenuePerformanceRow[],
  sort: PerformanceSort,
): VenuePerformanceRow[] {
  return [...rows].sort((a, b) => {
    if (sort.key === 'name') {
      const cmp = a.name.localeCompare(b.name, 'sr');
      return sort.desc ? -cmp : cmp;
    }
    const left = a[sort.key];
    const right = b[sort.key];
    if (left === null && right === null) return a.name.localeCompare(b.name, 'sr');
    if (left === null) return 1;
    if (right === null) return -1;
    if (left !== right) return sort.desc ? right - left : left - right;
    return a.name.localeCompare(b.name, 'sr');
  });
}
