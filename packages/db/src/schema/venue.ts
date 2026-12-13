import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { chains } from './chain';
import { venueStatusEnum, venueTypeEnum } from './enums';

export const venues = pgTable(
  'venues',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    // Every venue belongs to a chain. restrict: a chain with venues can't
    // be hard-deleted (soft delete is the path anyway).
    chainId: uuid('chain_id')
      .notNull()
      .references(() => chains.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    type: venueTypeEnum('type').notNull(),
    address: text('address').notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    // PIB belongs to the legal entity (chains.pib).
    // Kept nullable for history / a future franchise model; no longer written.
    pib: text('pib'),
    // article name the venue rings up at the till (O10 dispute matching)
    fiscalArticleName: text('fiscal_article_name').notNull().default('Klopino kesa'),
    // O12: the venue's OWN bag description shown on the buyer offer detail —
    // per VENUE (a chain can run a bakery and a restaurant); null → the app
    // falls back to the generic per-type copy.
    bagDescription: text('bag_description'),
    status: venueStatusEnum('status').notNull().default('ONBOARDING'),
    // Publish from the chain default template unless this venue overrides it.
    usesChainDefault: boolean('uses_chain_default').notNull().default(true),
    // Owner switches: a pause stops future publishing only (billing runs);
    // deactivation hides the venue and stops the monthly fee for idle months.
    // Both are distinct from the admin lifecycle in `status`, which trumps them.
    publishingPaused: boolean('publishing_paused').notNull().default(false),
    deactivated: boolean('deactivated').notNull().default(false),
    collectedBagsTotal: integer('collected_bags_total').notNull().default(0),
    // When this venue's free trial ends; null until the chain's start-mode
    // trigger fires, OR when the venue simply has no trial (billed
    // from day one — trialDays 0 resolves to null, never `now`). Both fee
    // inserts consult it via @so/domain inTrial/monthlyFeeWaived. Admin may
    // adjust it manually (VENUE_TRIAL_ADJUST).
    trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
    // Set once when the chain's start-mode
    // trigger fires (creation in ACTIVATION, first publish in FIRST_PUBLISH)
    // or when an admin sets a trial end manually — regardless of whether that
    // resolved a trial (trialEndsAt non-null) or no trial at all (stays
    // null). This is a CONSUMED-TRIGGER flag, not a billing input: it is what
    // lets "no trial" be represented as trialEndsAt=NULL while still keeping
    // the documented rule that a later trial-config change on the chain only
    // applies to FUTURE trial starts, never retroactively to a venue whose
    // trigger already fired.
    trialStartedAt: timestamp('trial_started_at', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [index('venues_chain_id_idx').on(t.chainId)],
);
