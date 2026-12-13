import { describe, expect, it } from 'vitest';
import {
  venueNoteCreateRequestSchema,
  venueNoteDayQuerySchema,
  venueNoteListQuerySchema,
  venueNotePageSchema,
  venueNoteResponseSchema,
  venueNoteUpdateRequestSchema,
} from './venue-note';

const venueId = '018f6f2a-0000-7000-8000-000000000001';

describe('venueNoteCreateRequestSchema', () => {
  it('accepts a trimmed body up to 500 chars, a date and at least one venue', () => {
    const parsed = venueNoteCreateRequestSchema.parse({
      body: '  U kese idu i kifle od juče.  ',
      noteDate: '2026-07-07',
      venueIds: [venueId],
    });
    expect(parsed.body).toBe('U kese idu i kifle od juče.');
  });

  it('rejects an empty/whitespace body, 501 chars, bad dates, empty venueIds', () => {
    const base = { noteDate: '2026-07-07', venueIds: [venueId] };
    expect(venueNoteCreateRequestSchema.safeParse({ ...base, body: '   ' }).success).toBe(false);
    expect(venueNoteCreateRequestSchema.safeParse({ ...base, body: 'x'.repeat(501) }).success).toBe(
      false,
    );
    expect(
      venueNoteCreateRequestSchema.safeParse({ ...base, body: 'ok', noteDate: '7.7.2026' }).success,
    ).toBe(false);
    expect(
      venueNoteCreateRequestSchema.safeParse({ body: 'ok', noteDate: '2026-07-07', venueIds: [] })
        .success,
    ).toBe(false);
  });
});

describe('venueNoteUpdateRequestSchema', () => {
  it('requires at least one field', () => {
    expect(venueNoteUpdateRequestSchema.safeParse({}).success).toBe(false);
    expect(venueNoteUpdateRequestSchema.safeParse({ body: 'novo' }).success).toBe(true);
    expect(venueNoteUpdateRequestSchema.safeParse({ noteDate: '2026-07-08' }).success).toBe(true);
    expect(venueNoteUpdateRequestSchema.safeParse({ venueIds: [venueId] }).success).toBe(true);
  });
});

describe('venueNoteListQuerySchema', () => {
  it('all filters optional; dates must be ISO days', () => {
    // No filters set — only the report defaults remain.
    expect(venueNoteListQuerySchema.parse({})).toEqual({
      sort: 'noteDate',
      dir: 'desc',
      page: 1,
      pageSize: 12,
    });
    expect(venueNoteListQuerySchema.safeParse({ from: '2026-07-07' }).success).toBe(true);
    expect(venueNoteListQuerySchema.safeParse({ from: 'sutra' }).success).toBe(false);
  });

  it('rejects a swapped range (from after to)', () => {
    expect(
      venueNoteListQuerySchema.safeParse({ from: '2026-07-08', to: '2026-07-07' }).success,
    ).toBe(false);
    expect(
      venueNoteListQuerySchema.safeParse({ from: '2026-07-07', to: '2026-07-08' }).success,
    ).toBe(true);
  });

  it('applies report defaults (sort/dir/page/pageSize)', () => {
    expect(venueNoteListQuerySchema.parse({})).toMatchObject({
      sort: 'noteDate',
      dir: 'desc',
      page: 1,
      pageSize: 12,
    });
  });

  it('rejects a swapped createdAt range', () => {
    expect(
      venueNoteListQuerySchema.safeParse({ createdFrom: '2026-07-08', createdTo: '2026-07-07' })
        .success,
    ).toBe(false);
    expect(
      venueNoteListQuerySchema.safeParse({ createdFrom: '2026-07-07', createdTo: '2026-07-08' })
        .success,
    ).toBe(true);
  });

  it('trims search to max 200 chars', () => {
    expect(venueNoteListQuerySchema.parse({ search: '  hi  ' }).search).toBe('hi');
    expect(venueNoteListQuerySchema.safeParse({ search: 'x'.repeat(201) }).success).toBe(false);
  });

  it('rejects junk sort/dir enums', () => {
    expect(venueNoteListQuerySchema.safeParse({ sort: 'body' }).success).toBe(false);
    expect(venueNoteListQuerySchema.safeParse({ dir: 'up' }).success).toBe(false);
    expect(venueNoteListQuerySchema.safeParse({ sort: 'author', dir: 'asc' }).success).toBe(true);
  });

  it('coerces page/pageSize from query strings and clamps', () => {
    const parsed = venueNoteListQuerySchema.parse({ page: '2', pageSize: '50' });
    expect(parsed).toMatchObject({ page: 2, pageSize: 50 });
    expect(venueNoteListQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(venueNoteListQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
    expect(venueNoteListQuerySchema.safeParse({ pageSize: '0' }).success).toBe(false);
  });
});

describe('venueNotePageSchema', () => {
  it('parses an envelope of items + total', () => {
    const parsed = venueNotePageSchema.parse({
      items: [
        {
          id: venueId,
          body: 'ok',
          noteDate: '2026-07-07',
          venues: [{ id: venueId, name: 'Vračar' }],
          author: { id: venueId, name: 'Milica', role: 'CHAIN_OWNER' },
          canEdit: true,
          canDelete: true,
          createdAt: '2026-07-07T08:00:00.000Z',
        },
      ],
      total: 1,
    });
    expect(parsed.total).toBe(1);
    expect(parsed.items).toHaveLength(1);
  });
});

describe('venueNoteResponseSchema', () => {
  it('whitelists fields — unknown props like authorId/chainId are stripped', () => {
    const parsed = venueNoteResponseSchema.parse({
      id: venueId,
      body: 'ok',
      noteDate: '2026-07-07',
      venues: [{ id: venueId, name: 'Vračar' }],
      author: { id: venueId, name: 'Milica', role: 'CHAIN_OWNER' },
      canEdit: true,
      canDelete: true,
      createdAt: '2026-07-07T08:00:00.000Z',
      authorId: 'x',
      chainId: 'y',
    });
    expect(parsed).not.toHaveProperty('authorId');
    expect(parsed).not.toHaveProperty('chainId');
  });

  it('carries createdAt as an ISO datetime string and rejects junk', () => {
    expect(
      venueNoteResponseSchema.safeParse({
        id: venueId,
        body: 'ok',
        noteDate: '2026-07-07',
        venues: [],
        author: { id: venueId, name: 'Milica', role: 'CHAIN_OWNER' },
        canEdit: true,
        canDelete: true,
        createdAt: 'not-a-datetime',
      }).success,
    ).toBe(false);
  });
});

describe('venueNoteDayQuerySchema', () => {
  it('date is optional and must be an ISO day', () => {
    expect(venueNoteDayQuerySchema.parse({})).toEqual({});
    expect(venueNoteDayQuerySchema.safeParse({ date: '2026-07-07' }).success).toBe(true);
    expect(venueNoteDayQuerySchema.safeParse({ date: 'danas' }).success).toBe(false);
  });
});
