import { STAFF_ROLES } from '@so/domain';
import { users } from '@so/db/schema';
import { createInsertSchema, createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { accountEmailSchema } from './account-email';

// Staff identity in responses — an explicit whitelist, so a column added to
// `users` later never reaches a response unless it is listed here.
export const userResponseSchema = createSelectSchema(users).pick({
  id: true,
  chainId: true,
  email: true,
  name: true,
  role: true,
  passwordSetAt: true,
  createdAt: true,
});
export type UserResponse = z.infer<typeof userResponseSchema>;

// Invite/create a staff account. chainId + actor scope come from the session,
// never the body; role authority (anti-escalation) is enforced server-side.
// venueIds applies to venue accounts (VENUE_OWNER/VENUE_STAFF), empty for a
// CHAIN_OWNER (which ADMIN creates).
export const userCreateRequestSchema = createInsertSchema(users)
  .pick({ email: true, name: true, role: true })
  .extend({
    email: accountEmailSchema,
    name: z.string().min(1).max(120),
    venueIds: z.array(z.uuid()).default([]),
    password: z.string().min(10).max(200),
  });
export type UserCreateRequest = z.infer<typeof userCreateRequestSchema>;

// Staff "who am I": the web decides which nav/sections to OFFER from
// this — the API guards remain the source of truth. Explicit whitelist
// (no drizzle derivation) so nothing can leak by adding a column.
export const staffMeResponseSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  role: z.enum(STAFF_ROLES),
  // Chain fields are null only for platform ADMIN (chainless by definition).
  chainId: z.string().nullable(),
  chainName: z.string().nullable(),
  // Short-lived presigned GET; null when no photo or a presign hiccup.
  avatarUrl: z.string().nullable(),
  // The user's active venue assignments (empty for a chain owner — they cover
  // the whole chain; the UI shows „Ceo lanac" in that case).
  venues: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export type StaffMeResponse = z.infer<typeof staffMeResponseSchema>;

// Staff list row. Explicit whitelist — nothing leaks by adding a column.
// `venues` lists ALL of the user's active assignments (same chain, so full
// transparency). `manageable` is decided by the API for the requesting actor
// (never self, never a chain-level account); which of the row's venues the
// actor may edit is the intersection with the actor's own scoped venues.
export const staffListItemSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: z.enum(STAFF_ROLES),
  venues: z.array(z.object({ id: z.uuid(), name: z.string() })),
  // Presigned GET URL (short-lived) — the storage KEY never crosses the API.
  avatarUrl: z.string().nullable(),
  manageable: z.boolean(),
});
export type StaffListItem = z.infer<typeof staffListItemSchema>;

// Staff update (PATCH /users/:id): name fix and/or replace-assignments. The
// actor edits only venues within its own authority (enforced server-side via
// canAssignRole per venue); an empty venue set is NOT expressible here —
// removing all access is the explicit offboard endpoint. Email (login
// identity) and role are immutable in MVP.
export const staffUpdateRequestSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    venueIds: z.array(z.uuid()).min(1).optional(),
    // A verified storage key to set the profile photo, or null to clear it.
    // The old object is deleted server-side on every change — no orphans.
    avatarKey: z.string().min(1).max(300).nullable().optional(),
  })
  .refine(
    (body) =>
      body.name !== undefined || body.venueIds !== undefined || body.avatarKey !== undefined,
    { message: 'at least one field required' },
  );
export type StaffUpdateRequest = z.infer<typeof staffUpdateRequestSchema>;

// Self-update (PATCH /users/me): name and/or photo ONLY — venueIds is not even
// expressible on the self path, so a worker can never grant themselves access.
// The route carries no id, so there is no IDOR surface by construction.
export const selfProfileUpdateRequestSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    avatarKey: z.string().min(1).max(300).nullable().optional(),
  })
  .refine((b) => b.name !== undefined || b.avatarKey !== undefined, {
    message: 'at least one field required',
  });
export type SelfProfileUpdateRequest = z.infer<typeof selfProfileUpdateRequestSchema>;
