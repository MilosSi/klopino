import { CHAIN_STATUSES, FEE_MODELS, TRIAL_START_MODES, VENUE_STATUSES } from '@so/domain';
import { chains } from '@so/db/schema';
import { createInsertSchema, createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { accountEmailSchema } from './account-email';

// ---- per-chain bag-fee model (FIXED amount | PERCENT of offer price) ----

/**
 * Read projection of a fee model: exactly one of bagFee / bagFeePercentBp is
 * set. Used by every pricing-bearing response so the FE renders
 * `80 RSD` or `15 %` from one shape.
 */
export const chainFeeModelFieldsSchema = z.object({
  feeModel: z.enum(FEE_MODELS),
  /** Integer minor units; non-null iff feeModel = FIXED. */
  bagFee: z.number().int().nullable(),
  /** Basis points (1500 = 15.00 %), 1..10000; non-null iff feeModel = PERCENT. */
  bagFeePercentBp: z.number().int().nullable(),
});
export type ChainFeeModelFields = z.infer<typeof chainFeeModelFieldsSchema>;

/** Either/or shape check — mirrors the DB CHECK `chain_pricing_fee_model_shape`. */
function refineFeeModelShape(
  value: { feeModel: 'FIXED' | 'PERCENT'; bagFee: number | null; bagFeePercentBp: number | null },
  ctx: z.RefinementCtx,
): void {
  switch (value.feeModel) {
    case 'FIXED': {
      if (value.bagFee === null || value.bagFee <= 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['bagFee'],
          message: 'FIXED requires a positive bagFee',
        });
      }
      if (value.bagFeePercentBp !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['bagFeePercentBp'],
          message: 'FIXED must not carry bagFeePercentBp',
        });
      }
      return;
    }
    case 'PERCENT': {
      if (
        value.bagFeePercentBp === null ||
        value.bagFeePercentBp < 1 ||
        value.bagFeePercentBp > 10000
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['bagFeePercentBp'],
          message: 'PERCENT requires bagFeePercentBp in 1..10000',
        });
      }
      if (value.bagFee !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['bagFee'],
          message: 'PERCENT must not carry bagFee',
        });
      }
      return;
    }
    default: {
      const exhaustive: never = value.feeModel;
      ctx.addIssue({
        code: 'custom',
        path: ['feeModel'],
        message: `unknown fee model ${String(exhaustive)}`,
      });
    }
  }
}

/**
 * Write-side fee-model fields (admin create / pricing PATCH): feeModel
 * defaults to FIXED (the O3 default), the value fields are optional on the
 * wire and normalised to explicit nulls; the either/or rule is a superRefine.
 */
const chainFeeModelInputShape = {
  feeModel: z.enum(FEE_MODELS).default('FIXED'),
  bagFee: z
    .number()
    .int()
    .positive()
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  bagFeePercentBp: z
    .number()
    .int()
    .nullable()
    .optional()
    .transform((v) => v ?? null),
};

// Explicit whitelist (never a bare select): only fields the API intends to
// expose. The chain has no PII columns, but listing them keeps a future
// sensitive column off the wire by construction rather than by discipline.
// Column overrides: drizzle-zod infers integer/text as Buffer in this version —
// the explicit types keep the inferred shape correct (same rationale as
// invoice.ts).
export const chainResponseSchema = createSelectSchema(chains, {
  name: z.string(),
  pib: z.string(),
  registrationNumber: z.string(),
  logoUrl: z.string().nullable(),
  monthlyFeePerVenue: z.number().int(),
})
  .pick({
    id: true,
    name: true,
    pib: true,
    registrationNumber: true,
    logoUrl: true,
    status: true,
    monthlyFeePerVenue: true,
    createdAt: true,
    updatedAt: true,
  })
  // The chain's CURRENT fee model (resolved pricing, not the legacy column).
  .extend(chainFeeModelFieldsSchema.shape);
export type ChainResponse = z.infer<typeof chainResponseSchema>;

/** Serbian tax id (PIB): 8–13 digits. */
export const chainPibSchema = z.string().regex(/^\d{8,13}$/, 'PIB must be 8–13 digits');

/** A chain's contact or billing mailbox. */
export const chainContactEmailSchema = z.email().max(160);

// A real phone, not free text: optional +, then digits with the usual
// separators (space, -, /); 6–15 digits total. Shared by the chain create /
// admin update / owner settings schemas so the rule lives in one place.
export const chainContactPhoneSchema = z
  .string()
  .max(40)
  .regex(/^\+?[\d\s/-]+$/, 'Invalid phone number')
  .refine(
    (value) => {
      const digits = value.replace(/\D/g, '').length;
      return digits >= 6 && digits <= 15;
    },
    { message: 'Invalid phone number' },
  );

/**
 * Sanity bounds for admin-entered trial dates — a server-side guard WIDER than
 * the UI's DatePicker range, so legitimate edge cases pass while a mistyped
 * year (0013, 2103) cannot reach the DB. Evaluated at parse time.
 */
const TRIAL_DATE_MIN_MS = Date.UTC(2026, 0, 1);
const TRIAL_DATE_MAX_AHEAD_MS = 3 * 365 * 86_400_000;
const withinTrialDateBounds = (date: Date): boolean =>
  date.getTime() >= TRIAL_DATE_MIN_MS && date.getTime() <= Date.now() + TRIAL_DATE_MAX_AHEAD_MS;
export const boundedTrialDateSchema = z.coerce
  .date()
  .refine(withinTrialDateBounds, { message: 'Date out of plausible range' });

// ADMIN creates a chain (+ its first CHAIN_OWNER, handled separately). Prices
// are set on creation; they live on the chain so changing them needs no
// release. Amounts are integer minor units.
// Invite flow: firstOwner carries NO password — the owner receives
// an e-mail with a set-password link and logs in only after
// completing it („Vlasnik dobija e-poštu sa linkom za postavljanje lozinke").
export const chainCreateRequestSchema = createInsertSchema(chains)
  .pick({ name: true, pib: true, registrationNumber: true, logoUrl: true })
  .extend({
    name: z.string().min(1).max(120),
    pib: chainPibSchema,
    registrationNumber: z.string().min(1).max(20),
    logoUrl: z.url().max(500).optional(),
    ...chainFeeModelInputShape,
    monthlyFeePerVenue: z.number().int().positive(),
    // Optional public contact (buyers/support) set at creation and later
    // editable via PATCH /admin/chains/:id.
    contactEmail: chainContactEmailSchema.nullable().optional(),
    contactPhone: chainContactPhoneSchema.nullable().optional(),
    // Finance/billing recipient for issued invoices(admin-only). Optional
    // at create — most chains won't set it initially.
    billingEmail: chainContactEmailSchema.nullable().optional(),
    // Trial config chosen at creation. Defaults mirror the DB
    // defaults so non-UI callers keep today's behavior; the admin UI always
    // sends the explicit triple.
    trialDays: z.number().int().min(0).max(365).default(30),
    trialStartMode: z.enum(TRIAL_START_MODES).default('FIRST_PUBLISH'),
    trialUntil: boundedTrialDateSchema.nullable().default(null),
    /** First CHAIN_OWNER account created together with the chain (admin-only). */
    firstOwner: z.object({
      email: accountEmailSchema,
      name: z.string().min(1).max(120),
    }),
  })
  .superRefine(refineFeeModelShape)
  .refine((body) => body.trialUntil === null || body.trialDays === 0, {
    // A fixed „free until X" must not silently resurrect the day-count default
    // for venues added after X — the UI sends trialDays 0 in that mode.
    message: 'A fixed trialUntil requires trialDays 0',
    path: ['trialUntil'],
  });
export type ChainCreateRequest = z.infer<typeof chainCreateRequestSchema>;

/**
 * PATCH /admin/chains/:id — full-object edit of a chain's identity
 * and contact fields (admin-only). The form prefills and sends every field, so
 * nullables are explicit; pricing and logo keep their dedicated endpoints and
 * the owner's login email is not editable here.
 */
export const adminChainUpdateRequestSchema = z.object({
  name: z.string().min(1).max(120),
  pib: chainPibSchema,
  registrationNumber: z.string().min(1).max(20),
  contactEmail: chainContactEmailSchema.nullable(),
  contactPhone: chainContactPhoneSchema.nullable(),
  billingEmail: chainContactEmailSchema.nullable(),
});
export type AdminChainUpdateRequest = z.infer<typeof adminChainUpdateRequestSchema>;

// ---- admin „Lanci" list/detail + effective-dated pricing ----

/** One effective-dated price row (`YYYY-MM`, same format as billingPeriodOf). */
export const chainPricingValuesSchema = chainFeeModelFieldsSchema
  .extend({
    monthlyFeePerVenue: z.number().int(),
    validFromPeriod: z.string().regex(/^\d{4}-\d{2}$/),
  })
  .superRefine(refineFeeModelShape);
export type ChainPricingValues = z.infer<typeof chainPricingValuesSchema>;

/**
 * The pricing block on the admin chain detail: what applies to the RUNNING
 * billing period, the next-period change if one is scheduled („Nove vrednosti
 * važe od sledeće fakture"), and the full history newest-first.
 */
export const chainPricingSchema = z.object({
  current: chainPricingValuesSchema,
  pending: chainPricingValuesSchema.nullable(),
  history: z.array(chainPricingValuesSchema),
  /** The period a price change saved now takes effect from (`YYYY-MM`). */
  nextPeriod: z.string().regex(/^\d{4}-\d{2}$/),
});
export type ChainPricing = z.infer<typeof chainPricingSchema>;

/** PATCH /admin/chains/:id/pricing — new values for the NEXT billing period. */
export const chainPricingUpdateRequestSchema = z
  .object({
    ...chainFeeModelInputShape,
    monthlyFeePerVenue: z.number().int().positive(),
  })
  .superRefine(refineFeeModelShape);
export type ChainPricingUpdateRequest = z.infer<typeof chainPricingUpdateRequestSchema>;

// ---- per-chain trial config ----

/**
 * The trial block on the admin chain detail: how long a NEW venue's free trial
 * runs (`trialDays`, 0 = none), when the clock starts (`trialStartMode`), and
 * the negotiated fixed date (`trialUntil`, „besplatno do 1.1.2027") that wins
 * over trialDays while it is still in the future.
 */
export const chainTrialSchema = z.object({
  trialDays: z.number().int(),
  trialStartMode: z.enum(TRIAL_START_MODES),
  trialUntil: z.date().nullable(),
});
export type ChainTrial = z.infer<typeof chainTrialSchema>;

/**
 * PATCH /admin/chains/:id/trial — plain (non-effective-dated) config update:
 * it affects only FUTURE trial starts. `applyToExistingVenues: true`
 * additionally BULK-sets `trialEndsAt` of the chain's live venues to
 * `trialUntil` — valid only with a FUTURE date (a past/absent one would
 * silently end every venue's trial instead of extending it).
 */
export const chainTrialUpdateRequestSchema = z
  .object({
    trialDays: z.number().int().min(0).max(365),
    trialStartMode: z.enum(TRIAL_START_MODES),
    trialUntil: boundedTrialDateSchema.nullable(),
    applyToExistingVenues: z.boolean().optional(),
  })
  .refine(
    (body) =>
      body.applyToExistingVenues !== true ||
      (body.trialUntil !== null && body.trialUntil.getTime() > Date.now()),
    {
      message: 'applyToExistingVenues requires a future trialUntil',
      path: ['applyToExistingVenues'],
    },
  )
  .refine((body) => body.trialUntil === null || body.trialDays === 0, {
    // Same invariant as the create schema: a fixed „free until X" must not
    // silently resurrect the day-count default after X passes.
    message: 'A fixed trialUntil requires trialDays 0',
    path: ['trialUntil'],
  });
export type ChainTrialUpdateRequest = z.infer<typeof chainTrialUpdateRequestSchema>;

/** GET /admin/chains query — q searches name, PIB and owner e-mail. */
export const adminChainListQuerySchema = z.object({
  q: z.string().max(200).optional(),
  // name sorts ascending in SQL; noShowRate sorts worst-first on the composed
  // page (rates only exist after aggregation).
  sort: z.enum(['name', 'noShowRate']).default('name'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});
export type AdminChainListQuery = z.infer<typeof adminChainListQuerySchema>;

/**
 * Admin chain list item. ownerEmail is intended admin-facing contact data
 * (first CHAIN_OWNER by createdAt); sold/no-show numbers are trailing-30-day
 * aggregates through the same domain rules as the Pregled. The UI derives
 * „jedan lokal · sopstveni ugovor" from venueCount === 1 itself.
 */
export const adminChainListItemSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  pib: z.string(),
  status: z.enum(CHAIN_STATUSES),
  ownerEmail: z.string().nullable(),
  venueCount: z.number().int(),
  soldTotal: z.number().int(),
  noShowRate: z.number().nullable(),
  /** The domain red-flag rule (strictly above 25%) applied to `noShowRate`. */
  noShowFlagged: z.boolean(),
  noShowCount: z.number().int(),
  /** Current-period pricing (resolved, integer minor units / bp). */
  ...chainFeeModelFieldsSchema.shape,
  monthlyFeePerVenue: z.number().int(),
});
export type AdminChainListItem = z.infer<typeof adminChainListItemSchema>;

export const adminChainListResponseSchema = z.object({
  items: z.array(adminChainListItemSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type AdminChainListResponse = z.infer<typeof adminChainListResponseSchema>;

/** Per-venue row on the chain detail (30d outcomes via the domain rules). */
export const adminChainVenueSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  address: z.string(),
  status: z.enum(VENUE_STATUSES),
  soldTotal30d: z.number().int(),
  noShowRate30d: z.number().nullable(),
  /** The domain red-flag rule (strictly above 25%) applied to `noShowRate30d`. */
  noShowFlagged: z.boolean(),
  noShowCount30d: z.number().int(),
  createdAt: z.date(),
});
export type AdminChainVenue = z.infer<typeof adminChainVenueSchema>;

/**
 * GET /admin/chains/:id — the full admin chain workspace. Explicit whitelist:
 * the owner card carries name/e-mail/passwordSetAt ONLY (intended admin-facing
 * data) — password hashes and reset-token material are unrepresentable here.
 */
export const adminChainDetailSchema = z.object({
  chain: z.object({
    id: z.uuid(),
    name: z.string(),
    pib: z.string(),
    registrationNumber: z.string(),
    status: z.enum(CHAIN_STATUSES),
    createdAt: z.date(),
    /** Short-lived presigned GET, or null (no logo / presign degraded). */
    logoUrl: z.string().nullable(),
    // Contact + billing fields for the admin edit form to prefill.
    contactEmail: z.string().nullable(),
    contactPhone: z.string().nullable(),
    billingEmail: z.string().nullable(),
  }),
  kpi: z.object({
    venueCounts: z.object({
      ACTIVE: z.number().int(),
      ONBOARDING: z.number().int(),
      SUSPENDED: z.number().int(),
      TERMINATED: z.number().int(),
    }),
    soldTotal30d: z.number().int(),
    noShowCount30d: z.number().int(),
    noShowRate30d: z.number().nullable(),
    /** All-time PROVEN false no-shows (shared predicate with the Pregled). */
    disputesProvenFalse: z.number().int(),
    disputesOpen: z.number().int(),
    /** Sum of the chain's billing items for the RUNNING period; null = none. */
    currentPeriodInvoiceTotal: z.number().int().nullable(),
    /** The running billing period (`YYYY-MM`, Belgrade calendar). */
    currentPeriod: z.string().regex(/^\d{4}-\d{2}$/),
    /** Proven false no-shows after which the contract can be terminated. */
    terminationThreshold: z.number().int(),
  }),
  /** The SAME >25% domain rule applied to the chain-level 30d aggregate. */
  redFlag: z.object({
    above25: z.boolean(),
    worstVenue: z.object({ id: z.uuid(), name: z.string(), noShowRate: z.number() }).nullable(),
  }),
  pricing: chainPricingSchema,
  /** The chain's trial config (read-only card line + edit dialog). */
  trial: chainTrialSchema,
  /** First CHAIN_OWNER by createdAt; null only for legacy data without one. */
  owner: z
    .object({
      name: z.string(),
      email: z.string(),
      /** Null = invited, never activated (gates „Pošalji ponovo poziv"). */
      passwordSetAt: z.date().nullable(),
    })
    .nullable(),
  venues: z.array(adminChainVenueSchema),
});
export type AdminChainDetail = z.infer<typeof adminChainDetailSchema>;

/**
 * PATCH /admin/chains/:id/logo — a verified storage key to set
 * the chain logo, or null to clear it. Mirrors the owner-side settings rule;
 * the response exposes ONLY the presigned URL, never a storage key.
 */
export const adminChainLogoUpdateRequestSchema = z.object({
  logoKey: z.string().min(1).max(300).nullable(),
});
export type AdminChainLogoUpdateRequest = z.infer<typeof adminChainLogoUpdateRequestSchema>;

export const adminChainLogoResponseSchema = z.object({
  logoUrl: z.string().nullable(),
});
export type AdminChainLogoResponse = z.infer<typeof adminChainLogoResponseSchema>;

/**
 * PATCH /admin/chains/:id/terminate („Raskini ceo lanac"). Reason is
 * schema-optional like the venue lifecycle — the UI enforces it.
 */
export const chainTerminateRequestSchema = z.object({
  reason: z.string().max(2000).optional(),
});
export type ChainTerminateRequest = z.infer<typeof chainTerminateRequestSchema>;

// Owner-facing chain settings. Explicit whitelist;
// logoUrl is a short-lived presigned GET minted per response — the storage key
// never crosses the API. Prices are displayed here but changed ONLY by the
// Klopino team — they are absent from the update schema.
export const chainSettingsResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  pib: z.string(),
  contactEmail: z.string().nullable(),
  contactPhone: z.string().nullable(),
  logoUrl: z.string().nullable(),
  ...chainFeeModelFieldsSchema.shape,
  monthlyFeePerVenue: z.number().int(),
});
export type ChainSettingsResponse = z.infer<typeof chainSettingsResponseSchema>;

export const chainSettingsUpdateRequestSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    contactEmail: chainContactEmailSchema.nullable().optional(),
    // A real phone, not free text: optional +, then digits with the usual
    // separators (space, -, /); 6–15 digits total (landline or mobile).
    contactPhone: z
      .string()
      .max(40)
      .regex(/^\+?[\d\s/-]+$/, 'Invalid phone number')
      .refine(
        (value) => {
          const digits = value.replace(/\D/g, '').length;
          return digits >= 6 && digits <= 15;
        },
        { message: 'Invalid phone number' },
      )
      .nullable()
      .optional(),
    // A verified storage key to set the logo, or null to clear it. The old
    // object is deleted server-side on every change — no orphans.
    logoKey: z.string().min(1).max(300).nullable().optional(),
  })
  .refine(
    (body) =>
      body.name !== undefined ||
      body.contactEmail !== undefined ||
      body.contactPhone !== undefined ||
      body.logoKey !== undefined,
    { message: 'at least one field required' },
  );
export type ChainSettingsUpdateRequest = z.infer<typeof chainSettingsUpdateRequestSchema>;
