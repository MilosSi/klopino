import { z } from 'zod';
import { accountEmailSchema } from './account-email';

/**
 * Admin „Zaposleni": the platform team (role ADMIN, chainless).
 * A dedicated /admin/staff surface keeps the generic scope-aware GET /users
 * untouched. Explicit whitelist — adding a users column can never leak here.
 * PII rule: raw `passwordSetAt` (and of course `passwordHash`) never cross the
 * boundary — the UI only needs the derived `invitePending` bool.
 */
export const adminStaffItemSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  createdAt: z.date(),
  /** True until the invited admin completes the set-password link. */
  invitePending: z.boolean(),
  /** True for the caller's own row — renders the „ti" chip and hides offboard. */
  isSelf: z.boolean(),
});
export type AdminStaffItem = z.infer<typeof adminStaffItemSchema>;

/**
 * GET /admin/staff query — server-side q/invite/sort/pagination,
 * the same controls contract as the venues/buyers/invoices desks. `q` is a
 * contains match over name OR email (wildcards escaped server-side); `invite`
 * keys off the derived invite state (pending = the set-password link is still
 * open, active = the password is set).
 */
export const adminStaffListQuerySchema = z.object({
  q: z.string().max(200).optional(),
  invite: z.enum(['pending', 'active']).optional(),
  sort: z.enum(['name', 'createdAt']).default('name'),
  // Query params arrive as strings — stringbool parses "true"/"false" safely
  // (a plain coerce.boolean would turn "false" into true). Default false: the
  // default sort is name, A→Z.
  desc: z.stringbool().default(false),
  // Upper bound keeps a hostile page=10^12 from producing a giant OFFSET.
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});
export type AdminStaffListQuery = z.infer<typeof adminStaffListQuerySchema>;

/**
 * GET /admin/staff envelope (with server-side filters). `total`
 * counts the rows under ALL active filters (drives pagination); `inviteCounts`
 * is scoped to `q` but never to the invite filter, so the pills always show
 * the whole active/pending picture (buyers statusCounts pattern).
 */
export const adminStaffListResponseSchema = z.object({
  items: z.array(adminStaffItemSchema),
  total: z.number().int(),
  inviteCounts: z.object({
    active: z.number().int(),
    pending: z.number().int(),
  }),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type AdminStaffListResponse = z.infer<typeof adminStaffListResponseSchema>;

/**
 * POST /admin/staff — mint an ADMIN via the invite flow. No password field by
 * design: the account starts with an unusable hash and activates only through
 * the mailed set-password link. Role is implied (always ADMIN), never a field.
 */
export const adminStaffCreateRequestSchema = z.object({
  name: z.string().min(1).max(120),
  email: accountEmailSchema,
});
export type AdminStaffCreateRequest = z.infer<typeof adminStaffCreateRequestSchema>;
