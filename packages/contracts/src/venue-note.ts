import { STAFF_ROLES } from '@so/domain';
import { z } from 'zod';

// Venue notes ("Napomene"). Day-bound, owner-authored.
// `noteDate` is a Belgrade CALENDAR day as YYYY-MM-DD (never a timestamp).

const noteDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const noteBodySchema = z.string().trim().min(1).max(500);

export const venueNoteCreateRequestSchema = z.object({
  body: noteBodySchema,
  noteDate: noteDateSchema,
  venueIds: z.array(z.uuid()).min(1),
});
export type VenueNoteCreateRequest = z.infer<typeof venueNoteCreateRequestSchema>;

export const venueNoteUpdateRequestSchema = z
  .object({
    body: noteBodySchema.optional(),
    noteDate: noteDateSchema.optional(),
    venueIds: z.array(z.uuid()).min(1).optional(),
  })
  .refine(
    (body) => body.body !== undefined || body.noteDate !== undefined || body.venueIds !== undefined,
    { message: 'at least one field required' },
  );
export type VenueNoteUpdateRequest = z.infer<typeof venueNoteUpdateRequestSchema>;

// Explicit whitelist — nothing leaks by adding a column. canEdit/canDelete are
// computed SERVER-side (rules travel as data; the web never re-implements them).
export const venueNoteResponseSchema = z.object({
  id: z.uuid(),
  body: z.string(),
  noteDate: noteDateSchema,
  venues: z.array(z.object({ id: z.uuid(), name: z.string() })),
  author: z.object({ id: z.uuid(), name: z.string(), role: z.enum(STAFF_ROLES) }),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  // When the note was written — a report legitimately shows this (rendered as
  // date+time in the report; the strip/manager list ignore it).
  createdAt: z.iso.datetime(),
});
export type VenueNoteResponse = z.infer<typeof venueNoteResponseSchema>;

/**
 * GET /venue-notes — the management list (from=today) and the history report.
 * The report drives server-side filtering (two Belgrade-day ranges + free-text
 * search + venue), sorting, and pagination entirely through these params.
 */
export const venueNoteListQuerySchema = z
  .object({
    from: noteDateSchema.optional(),
    to: noteDateSchema.optional(),
    venueId: z.uuid().optional(),
    // createdAt filter is by Belgrade calendar day, inclusive.
    createdFrom: noteDateSchema.optional(),
    createdTo: noteDateSchema.optional(),
    search: z.string().trim().max(200).optional(),
    sort: z.enum(['noteDate', 'createdAt', 'author']).default('noteDate'),
    dir: z.enum(['asc', 'desc']).default('desc'),
    // Query params arrive as strings — coerce.
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(12),
  })
  .refine((query) => query.from === undefined || query.to === undefined || query.from <= query.to, {
    message: 'from must not be after to',
  })
  .refine(
    (query) =>
      query.createdFrom === undefined ||
      query.createdTo === undefined ||
      query.createdFrom <= query.createdTo,
    { message: 'createdFrom must not be after createdTo' },
  );
export type VenueNoteListQuery = z.infer<typeof venueNoteListQuerySchema>;

/** GET /venue-notes envelope — a page of notes plus the unpaged match total. */
export const venueNotePageSchema = z.object({
  items: z.array(venueNoteResponseSchema),
  total: z.number().int(),
});
export type VenueNotePage = z.infer<typeof venueNotePageSchema>;

/** GET /venues/:venueId/notes — the Danas strip (date defaults to today, server-side). */
export const venueNoteDayQuerySchema = z.object({
  date: noteDateSchema.optional(),
});
export type VenueNoteDayQuery = z.infer<typeof venueNoteDayQuerySchema>;
