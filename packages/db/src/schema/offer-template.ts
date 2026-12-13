import { sql } from 'drizzle-orm';
import { boolean, check, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { chains } from './chain';
import { publishModeEnum } from './enums';
import { venues } from './venue';

/**
 * Offer template — polymorphic: a CHAIN default (`chainId` set) or a
 * VENUE override (`venueId` set), exactly one of the two. The effective template
 * a venue publishes from is resolved by `resolveEffectiveTemplate` in @so/domain.
 */
export const offerTemplates = pgTable(
  'offer_templates',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    chainId: uuid('chain_id').references(() => chains.id, { onDelete: 'cascade' }),
    venueId: uuid('venue_id').references(() => venues.id, { onDelete: 'cascade' }),
    // ISO weekdays the template publishes on (1=Mon .. 7=Sun)
    daysOfWeek: integer('days_of_week').array().notNull(),
    // What the venue sells lives in offer_template_lines — the head
    // carries scheduling only.
    // local wall-clock "HH:MM" (Europe/Belgrade); converted to UTC per day
    windowStartLocal: text('window_start_local').notNull(),
    windowEndLocal: text('window_end_local').notNull(),
    // local wall-clock 'HH:MM' (Europe/Belgrade) at which the daily offer is
    // auto-published; hour granularity in MVP; default 10:00 preserves the
    // pre-feature behavior
    publishTimeLocal: text('publish_time_local').notNull().default('10:00'),
    active: boolean('active').notNull().default(true),
    // AUTO = hourly cron publishes on daysOfWeek at publishTimeLocal; MANUAL =
    // cron skips, venue publishes each day via 'Objavi danas'. Default AUTO
    // preserves prior behavior.
    publishMode: publishModeEnum('publish_mode').notNull().default('AUTO'),
    ...timestamps(),
  },
  (t) => [
    // Exactly one owner: a chain default XOR a venue override.
    check(
      'offer_templates_chain_xor_venue',
      sql`(${t.chainId} is not null) <> (${t.venueId} is not null)`,
    ),
    // An AUTO template MUST have at least one weekday, or the cron would treat
    // it as active yet silently never publish. MANUAL is exempt (it ignores
    // days). DB-backed so a raw-API partial PATCH can't land the inert state
    // the contract's autoNeedsDays refine guards against. `cardinality` is 0
    // for an empty array (array_length would be NULL and slip past the CHECK).
    check(
      'offer_templates_auto_needs_days',
      sql`${t.publishMode} = 'MANUAL' or cardinality(${t.daysOfWeek}) >= 1`,
    ),
    // At most one live default per chain, and one live override per venue.
    uniqueIndex('offer_templates_one_default_per_chain')
      .on(t.chainId)
      .where(sql`${t.chainId} is not null and ${t.deletedAt} is null`),
    uniqueIndex('offer_templates_one_override_per_venue')
      .on(t.venueId)
      .where(sql`${t.venueId} is not null and ${t.deletedAt} is null`),
  ],
);
