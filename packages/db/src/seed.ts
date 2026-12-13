import argon2 from 'argon2';
import { createDbClient } from './client';
import { resolveDevDatabaseUrl } from './testing';
import {
  bagCategoryLimits,
  buyers,
  chains,
  dailyOffers,
  offerTemplateLines,
  offerTemplates,
  userVenues,
  users,
  venues,
} from './schema';

// noUncheckedIndexedAccess makes returning()[0] possibly undefined; this guards
// it without a non-null assertion (which the lint forbids).
function first<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (!row) throw new Error(`seed: expected a ${what} row`);
  return row;
}

// Dev seed: a chain with a CHAIN_OWNER, two venues + a venue
// account assigned to them, a chain-default offer template, and a published
// daily offer. Run with `pnpm --filter @so/db db:seed`.
async function seed(): Promise<void> {
  // Demo data only: refuses production and any non-local database, so the dev
  // admin password below can never reach a real environment.
  const db = createDbClient(resolveDevDatabaseUrl());

  // Bootstrap platform ADMIN — chainless, idempotent on email. Runs
  // first and independently of chain seeding. Override creds via env in real
  // environments; the dev default exists only to make local setup runnable.
  await db
    .insert(users)
    .values({
      email: process.env.ADMIN_EMAIL ?? 'admin@klopino.example',
      name: 'Platform Admin',
      role: 'ADMIN',
      chainId: null,
      passwordHash: await argon2.hash(process.env.ADMIN_PASSWORD ?? 'changeme-dev-admin', {
        type: argon2.argon2id,
      }),
    })
    .onConflictDoNothing();

  // Platform price ranges per category. The migration seeds these too
  // (authoritative); this upsert only re-creates them if a test TRUNCATEd them.
  await db
    .insert(bagCategoryLimits)
    .values([
      { category: 'STANDARD', minPrice: 200, maxPrice: 500 },
      { category: 'PREMIUM', minPrice: 501, maxPrice: 700 },
      { category: 'GURMAN', minPrice: 701, maxPrice: 1000 },
    ])
    .onConflictDoNothing();

  const chain = first(
    await db
      .insert(chains)
      .values({
        name: 'Pekara Primer',
        pib: '10000000',
        registrationNumber: '20000000',
        // Explicit platform-default trial config (matches the DB defaults).
        trialDays: 30,
        trialStartMode: 'FIRST_PUBLISH',
      })
      .returning(),
    'chain',
  );

  // Chain owner: chain-scoped, no venue assignments.
  await db.insert(users).values({
    chainId: chain.id,
    email: 'owner@pekaraprimer.test',
    passwordHash: 'dev-placeholder-not-a-real-hash',
    name: 'Vlasnik Lanca',
    role: 'CHAIN_OWNER',
  });

  // Seeded venues are OUT of trial (trialEndsAt in the past) so billing
  // flows/suites stay billable. trialStartedAt is stamped 30 days before it
  // so this reads as a real historical trial (not a zero-length one) and
  // these venues' consumed trigger can never re-fire on a later publish.
  const trialEndsAt = new Date(Date.now() - 1);
  const trialStartedAt = new Date(trialEndsAt.getTime() - 30 * 86_400_000);
  const insertedVenues = await db
    .insert(venues)
    .values([
      {
        chainId: chain.id,
        name: 'Pekara Primer — Vračar',
        type: 'BAKERY',
        address: 'Njegoševa 1, Beograd',
        lat: 44.8014,
        lng: 20.4748,
        status: 'ACTIVE',
        trialEndsAt,
        trialStartedAt,
      },
      {
        chainId: chain.id,
        name: 'Pekara Primer — Stari grad',
        type: 'BAKERY',
        address: 'Knez Mihailova 5, Beograd',
        lat: 44.8165,
        lng: 20.4598,
        status: 'ACTIVE',
        usesChainDefault: false, // this venue overrides the chain default
        trialEndsAt,
        trialStartedAt,
      },
    ])
    .returning();
  const venue1 = first(insertedVenues.slice(0, 1), 'venue');
  const venue2 = first(insertedVenues.slice(1, 2), 'venue');

  // A venue worker assigned to the first venue (mobility: leaving = soft-delete
  // this assignment, not the account).
  const staff = first(
    await db
      .insert(users)
      .values({
        chainId: chain.id,
        email: 'radnik@pekaraprimer.test',
        passwordHash: 'dev-placeholder-not-a-real-hash',
        name: 'Radnik Vračar',
        role: 'VENUE_STAFF',
      })
      .returning(),
    'staff user',
  );
  await db.insert(userVenues).values({ userId: staff.id, venueId: venue1.id });

  // Buyers are email+password accounts. Seeded verified so they can reserve
  // in dev; the placeholder hash is not a real argon2 hash (dev seed only).
  await db.insert(buyers).values([
    {
      name: 'Ana Anić',
      email: 'ana@primer.test',
      passwordHash: 'dev-placeholder-not-a-real-hash',
      phone: '+381601234567',
      emailVerifiedAt: new Date(),
    },
    {
      name: 'Bojan Bojanić',
      email: 'bojan@primer.test',
      passwordHash: 'dev-placeholder-not-a-real-hash',
      phone: '+381607654321',
      emailVerifiedAt: new Date(),
    },
  ]);

  // Chain default template (inherited by venue1) + venue2's own override.
  const chainTpl = first(
    await db
      .insert(offerTemplates)
      .values({
        chainId: chain.id,
        daysOfWeek: [1, 2, 3, 4, 5],
        windowStartLocal: '19:30',
        windowEndLocal: '20:30',
      })
      .returning(),
    'chain template',
  );
  const venue2Tpl = first(
    await db
      .insert(offerTemplates)
      .values({
        venueId: venue2.id,
        daysOfWeek: [6, 7],
        windowStartLocal: '18:00',
        windowEndLocal: '19:00',
      })
      .returning(),
    'venue2 template',
  );

  // Lines: what each template sells. The chain default additionally sells
  // a GURMAN bag so dev data exercises two categories on one template.
  await db.insert(offerTemplateLines).values([
    { templateId: chainTpl.id, category: 'STANDARD', bagCount: 3, price: 400 },
    { templateId: chainTpl.id, category: 'GURMAN', bagCount: 1, price: 800 },
    { templateId: venue2Tpl.id, category: 'STANDARD', bagCount: 6, price: 500 },
  ]);

  await db.insert(dailyOffers).values({
    venueId: venue1.id,
    templateId: chainTpl.id,
    category: 'STANDARD',
    date: '2026-06-15',
    bagCountTotal: 3,
    bagCountRemaining: 3,
    price: 400,
    windowStartUtc: new Date('2026-06-15T17:30:00Z'),
    windowEndUtc: new Date('2026-06-15T18:30:00Z'),
  });

  process.stdout.write(
    'Seed complete: 1 chain, 1 owner + 1 staff, 2 venues, 2 buyers, 2 templates (3 lines), 1 offer.\n',
  );
}

seed()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    process.stderr.write(`Seed failed: ${String(error)}\n`);
    process.exit(1);
  });
