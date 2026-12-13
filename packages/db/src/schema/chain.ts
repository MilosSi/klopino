import { sql } from 'drizzle-orm';
import { check, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { chainStatusEnum, trialStartModeEnum } from './enums';

// A chain groups venues. Created by platform ADMIN with its first
// CHAIN_OWNER. A standalone bakery is simply a chain with one venue.
export const chains = pgTable(
  'chains',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    name: text('name').notNull(),
    pib: text('pib').notNull(),
    registrationNumber: text('registration_number').notNull(),
    logoUrl: text('logo_url'),
    // Owner-managed logo STORAGE KEY (chain-logos/<chainId>/…) — presigned GET
    // per response; old objects deleted on change (same pattern as avatars).
    // logoUrl above stays for the legacy admin-provided external URL.
    logoKey: text('logo_key'),
    // Public contact for buyers/support — optional.
    contactEmail: text('contact_email'),
    contactPhone: text('contact_phone'),
    // Finance/billing recipient for issued invoices. If null, invoices go
    // to the first CHAIN_OWNER's login email.
    billingEmail: text('billing_email'),
    status: chainStatusEnum('status').notNull().default('ACTIVE'),
    // Per-chain prices(minor units) — change without a code release; the DB
    // default is a safety net, the admin UI requires a value on creation.
    bagFee: integer('bag_fee').notNull().default(80),
    monthlyFeePerVenue: integer('monthly_fee_per_venue').notNull().default(1200),
    // Trial config — plain columns (NOT effective-dated like chain_pricing;
    // a change applies to FUTURE trial starts, never retroactively). DB defaults
    // are the platform values (30 days).
    trialDays: integer('trial_days').notNull().default(30),
    trialStartMode: trialStartModeEnum('trial_start_mode').notNull().default('FIRST_PUBLISH'),
    // Optional fixed trial end — while in the FUTURE it
    // wins over trialDays for every new trial start („besplatno do 1.1.2027"
    // deals); once past, it is inert and trialDays applies again.
    trialUntil: timestamp('trial_until', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    // PIB unique among live chains; a soft-deleted chain frees its PIB.
    uniqueIndex('chains_pib_unique')
      .on(t.pib)
      .where(sql`${t.deletedAt} is null`),
    check('chains_bag_fee_positive', sql`${t.bagFee} > 0`),
    check('chains_monthly_fee_positive', sql`${t.monthlyFeePerVenue} > 0`),
  ],
);
