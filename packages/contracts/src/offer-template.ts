import { offerTemplates } from '@so/db/schema';
import { PUBLISH_MODES } from '@so/domain';
import { createInsertSchema, createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { offerTemplateLineSchema, offerTemplateLinesSchema } from './bag-category';

// Explicit whitelist (never a bare select): the API exposes only these fields —
// `deletedAt` and any future internal column stay off the wire by construction.
// Column overrides: drizzle-zod infers integer/text/boolean as Buffer in this
// version — the explicit types keep the inferred shape correct (same rationale
// as invoice.ts).
export const offerTemplateResponseSchema = createSelectSchema(offerTemplates, {
  daysOfWeek: z.array(z.number().int()),
  windowStartLocal: z.string(),
  windowEndLocal: z.string(),
  publishTimeLocal: z.string(),
  active: z.boolean(),
  publishMode: z.enum(PUBLISH_MODES),
})
  .pick({
    id: true,
    chainId: true,
    venueId: true,
    daysOfWeek: true,
    windowStartLocal: true,
    windowEndLocal: true,
    publishTimeLocal: true,
    active: true,
    publishMode: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    // The category ladder — attached by the service (never a bare join
    // leak), ladder-ordered (STANDARD, PREMIUM, GURMAN).
    lines: z.array(offerTemplateLineSchema),
  });
export type OfferTemplateResponse = z.infer<typeof offerTemplateResponseSchema>;

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM');
// MVP publishes on the hour only; loosening to minute granularity is a validation-only change.
const timeOfDayHour = z.string().regex(/^([01]\d|2[0-3]):00$/, 'Expected HH:00 (hour granularity)');

/**
 * The pickup window must be a same-day forward interval (no cross-midnight
 * windows in MVP). Applied when both ends are present — a single-field PATCH
 * cannot be ordered against a value it does not carry (the DB row stays valid
 * because the wizard always sends the pair; a lone-field API caller is trusted
 * as any PATCH is).
 */
function windowOrdered(req: { windowStartLocal?: string; windowEndLocal?: string }): boolean {
  if (req.windowStartLocal === undefined || req.windowEndLocal === undefined) return true;
  return req.windowStartLocal < req.windowEndLocal;
}
const WINDOW_ORDER_RULE = {
  message: 'windowEndLocal must be after windowStartLocal',
  path: ['windowEndLocal'] as (string | number)[],
};

/**
 * The publish time must fall strictly before the pickup window start (a
 * template can't advertise a bag before it opens for reservation). Applied
 * when both are present — a single-field PATCH cannot be ordered against a
 * value it does not carry (same both-present stance as windowOrdered).
 */
function publishBeforeWindow(req: {
  publishTimeLocal?: string;
  windowStartLocal?: string;
}): boolean {
  if (req.publishTimeLocal === undefined || req.windowStartLocal === undefined) return true;
  return req.publishTimeLocal < req.windowStartLocal;
}
const PUBLISH_BEFORE_WINDOW_RULE = {
  message: 'publishTimeLocal must be before windowStartLocal',
  path: ['publishTimeLocal'] as (string | number)[],
};

/**
 * An AUTO template (the cron auto-publishes it) must carry at least one weekday
 * or it would never publish. Only enforced when this payload sets AUTO and
 * carries daysOfWeek (create always does; a partial PATCH toggling only
 * `active` carries neither and is unaffected). MANUAL allows an empty schedule.
 */
function autoNeedsDays(req: { publishMode?: 'AUTO' | 'MANUAL'; daysOfWeek?: number[] }): boolean {
  if ((req.publishMode ?? 'AUTO') !== 'AUTO') return true;
  if (req.daysOfWeek === undefined) return true;
  return req.daysOfWeek.length >= 1;
}
const AUTO_NEEDS_DAYS_RULE = {
  message: 'AUTO templates need at least one weekday',
  path: ['daysOfWeek'] as (string | number)[],
};

// Base object (no refinements) — the update schema derives from it; refinements
// are attached last because a refined schema cannot be `.extend`ed.
const offerTemplateWritableSchema = createInsertSchema(offerTemplates)
  .pick({
    daysOfWeek: true,
    windowStartLocal: true,
    windowEndLocal: true,
    publishTimeLocal: true,
  })
  .extend({
    // Empty allowed: a MANUAL template has no schedule. AUTO's ≥1-day floor is
    // enforced by the autoNeedsDays refine, not here.
    daysOfWeek: z.array(z.number().int().min(1).max(7)),
    windowStartLocal: timeOfDay,
    windowEndLocal: timeOfDay,
    publishTimeLocal: timeOfDayHour.optional(),
    publishMode: z.enum(PUBLISH_MODES).optional(),
    // Lines: the per-category ladder — REQUIRED on create (a template
    // without lines would sell nothing). The 1–3 + unique-category refine
    // lives INSIDE offerTemplateLinesSchema, so it survives the update
    // schema's `.partial()`.
    lines: offerTemplateLinesSchema,
  });

// venueId comes from the session, never the body.
export const offerTemplateCreateRequestSchema = offerTemplateWritableSchema
  .refine(windowOrdered, WINDOW_ORDER_RULE)
  .refine(publishBeforeWindow, PUBLISH_BEFORE_WINDOW_RULE)
  .refine(autoNeedsDays, AUTO_NEEDS_DAYS_RULE);
export type OfferTemplateCreateRequest = z.infer<typeof offerTemplateCreateRequestSchema>;

// ── Venue-facing offer-template update DTO ─────────────────────────────

// Adds `active` (soft-deactivation toggle) and makes every field optional so a
// PATCH can modify one field at a time; the window pair rule applies only when
// both ends travel together.
export const offerTemplateUpdateRequestSchema = offerTemplateWritableSchema
  .extend({ active: z.boolean() })
  .partial()
  .refine(windowOrdered, WINDOW_ORDER_RULE)
  .refine(publishBeforeWindow, PUBLISH_BEFORE_WINDOW_RULE)
  .refine(autoNeedsDays, AUTO_NEEDS_DAYS_RULE);
export type OfferTemplateUpdateRequest = z.infer<typeof offerTemplateUpdateRequestSchema>;
