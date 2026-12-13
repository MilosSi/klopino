import type { VenuePerformanceRow } from '@so/contracts';
import { describe, expect, it } from 'vitest';
import { filterVenues, sortVenues } from './performance-logic';

function row(over: Partial<VenuePerformanceRow>): VenuePerformanceRow {
  return {
    venueId: '0192f0c0-0000-7000-8000-000000000001',
    name: 'Lokal',
    published: 0,
    sold: 0,
    revenue: 0,
    sellThroughRate: null,
    noShowRate: null,
    diffFromChainPp: null,
    status: null,
    previous: { published: 0, sold: 0, revenue: 0, sellThroughRate: null },
    deltas: { sold: null, revenue: null, sellThroughPp: null },
    ...over,
  };
}

describe('sortVenues', () => {
  const rows = [
    row({ name: 'A', revenue: 100, sellThroughRate: 0.5 }),
    row({ name: 'B', revenue: 300, sellThroughRate: null }),
    row({ name: 'C', revenue: 200, sellThroughRate: 0.9 }),
  ];

  it('sorts by revenue desc by default direction given', () => {
    const sorted = sortVenues(rows, { key: 'revenue', desc: true });
    expect(sorted.map((entry) => entry.name)).toEqual(['B', 'C', 'A']);
  });

  it('nulls sort last regardless of direction', () => {
    const desc = sortVenues(rows, { key: 'sellThroughRate', desc: true });
    expect(desc.map((entry) => entry.name)).toEqual(['C', 'A', 'B']);
    const asc = sortVenues(rows, { key: 'sellThroughRate', desc: false });
    expect(asc.map((entry) => entry.name)).toEqual(['A', 'C', 'B']);
  });

  it('sorts by name with sr collation', () => {
    const named = [row({ name: 'Šabac' }), row({ name: 'Beograd' })];
    const sorted = sortVenues(named, { key: 'name', desc: false });
    expect(sorted.map((entry) => entry.name)).toEqual(['Beograd', 'Šabac']);
  });
});

describe('filterVenues', () => {
  const rows = [
    row({ name: 'Vračar', status: 'NEEDS_ATTENTION' }),
    row({ name: 'Zemun', status: 'EXCELLENT' }),
  ];

  it('search matches case-insensitively by name', () => {
    expect(filterVenues(rows, 'zem', false).map((entry) => entry.name)).toEqual(['Zemun']);
    expect(filterVenues(rows, '', false)).toHaveLength(2);
  });

  it('attentionOnly keeps only NEEDS_ATTENTION rows', () => {
    expect(filterVenues(rows, '', true).map((entry) => entry.name)).toEqual(['Vračar']);
  });
});
