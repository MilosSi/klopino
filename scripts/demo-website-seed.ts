/* eslint-disable no-console -- dev seed script, console is its UI (mirrors scripts/maestro-seed.ts) */
/**
 * Demo data for real buyer-app screenshots that match the marketing website's
 * example copy: a small Belgrade-centar chain ("Pekara Klopino" +
 * "Poslastičarnica Klopino"), today's offers, a verified buyer, and one
 * ACTIVE (RESERVED) reservation so the reservation-detail screen shows a
 * real pickup code.
 *
 * Seeds the DEV database (DATABASE_URL from apps/api/.env, same default the
 * app itself uses) — NEVER the test DB that RUN_DB_TESTS suites truncate.
 *
 * Run (same invocation shape as scripts/maestro-seed.ts, see
 * .github/workflows/maestro.yml):
 *
 *   cd packages/db && pnpm exec tsx ../../scripts/demo-website-seed.ts
 *
 * Idempotent: on every run this deletes ONLY the rows it owns — the chain by
 * its fixed demo PIB (its venues cascade-delete their offers, reservations,
 * and reservation events at the DB level via the FK ON DELETE CASCADE chain)
 * and the demo buyer by its fixed email — then reinserts fresh. Never
 * TRUNCATEs, never touches any other row.
 *
 * The reservation is created through the SAME production code path the API
 * uses (`createReservationTx`, apps/api/src/reservation/create.ts) inside a
 * DB transaction — atomic bag decrement, generated pickup code, appended
 * ReservationEvent — never an ad-hoc `status: 'RESERVED'` insert.
 */
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { createReservationTx } from '../apps/api/src/reservation/create';
import { belgradeDateISO, belgradeWindowToUtc } from '../packages/domain/src/time';
import { createDbClient } from '../packages/db/src/client';
import { resolveDevDatabaseUrl } from '../packages/db/src/testing';
import { deleteDemoVenueHistory } from './lib/demo-history';
import { buyers, chains, dailyOffers, venues } from '../packages/db/src/schema';

const PASSWORD = 'klopino-demo-123';
const DEMO_CHAIN_PIB = '19900001';
const DEMO_BUYER_EMAIL = 'demo@klopino.example';
const WINDOW_START_LOCAL = '19:30';
const WINDOW_END_LOCAL = '20:30';
const HOUR = 3600_000;

async function main() {
  const db = createDbClient(resolveDevDatabaseUrl());
  const now = new Date();

  // Window rolls to TOMORROW if "today"'s window has already opened by the
  // time the script runs — otherwise a script run at, say, 21:00 would seed
  // an already-half-elapsed (or already-closed, and therefore invisible —
  // browse() requires windowEndUtc > now) window, useless for a screenshot
  // session that starts a few minutes later.
  let offerDate = belgradeDateISO(now);
  let windowStartUtc = belgradeWindowToUtc(offerDate, WINDOW_START_LOCAL);
  let windowEndUtc = belgradeWindowToUtc(offerDate, WINDOW_END_LOCAL);
  if (now.getTime() >= windowStartUtc.getTime()) {
    offerDate = belgradeDateISO(new Date(now.getTime() + 24 * HOUR));
    windowStartUtc = belgradeWindowToUtc(offerDate, WINDOW_START_LOCAL);
    windowEndUtc = belgradeWindowToUtc(offerDate, WINDOW_END_LOCAL);
  }

  // --- idempotency: delete only what this script owns, then reinsert fresh ---
  const [existingChain] = await db
    .select({ id: chains.id })
    .from(chains)
    .where(eq(chains.pib, DEMO_CHAIN_PIB));
  if (existingChain) {
    const owned = await db
      .select({ id: venues.id })
      .from(venues)
      .where(eq(venues.chainId, existingChain.id));
    await deleteDemoVenueHistory(
      db,
      owned.map((v) => v.id),
    );
    await db.delete(venues).where(eq(venues.chainId, existingChain.id));
    await db.delete(chains).where(eq(chains.id, existingChain.id));
  }
  // The demo buyer's only reservation lived on a demo venue (removed above);
  // this drops the buyer row itself.
  await db.delete(buyers).where(eq(buyers.email, DEMO_BUYER_EMAIL));

  // --- chain + venues (Belgrade centar, a few hundred meters apart) ---
  const [chain] = await db
    .insert(chains)
    .values({ name: 'Klopino', pib: DEMO_CHAIN_PIB, registrationNumber: DEMO_CHAIN_PIB })
    .returning();
  if (!chain) throw new Error('chain');

  const [pekara] = await db
    .insert(venues)
    .values({
      chainId: chain.id,
      name: 'Pekara Klopino',
      type: 'BAKERY',
      address: 'Knez Mihailova 10, Beograd',
      lat: 44.8163,
      lng: 20.4606,
      pib: '19900002',
      status: 'ACTIVE',
    })
    .returning();
  if (!pekara) throw new Error('venue pekara');

  const [poslasticarnica] = await db
    .insert(venues)
    .values({
      chainId: chain.id,
      name: 'Poslastičarnica Klopino',
      type: 'PASTRY',
      address: 'Terazije 5, Beograd',
      lat: 44.8135,
      lng: 20.4595,
      pib: '19900003',
      status: 'ACTIVE',
    })
    .returning();
  if (!poslasticarnica) throw new Error('venue poslasticarnica');

  // --- today's (or, if rolled, tomorrow's) offers ---
  const [pekaraOffer] = await db
    .insert(dailyOffers)
    .values({
      venueId: pekara.id,
      date: offerDate,
      bagCountTotal: 3,
      bagCountRemaining: 3,
      category: 'STANDARD',
      price: 390,
      status: 'PUBLISHED',
      windowStartUtc,
      windowEndUtc,
    })
    .returning();
  if (!pekaraOffer) throw new Error('offer pekara');

  const [poslasticarnicaOffer] = await db
    .insert(dailyOffers)
    .values({
      venueId: poslasticarnica.id,
      date: offerDate,
      bagCountTotal: 1,
      bagCountRemaining: 1,
      category: 'STANDARD',
      price: 390,
      status: 'PUBLISHED',
      windowStartUtc,
      windowEndUtc,
    })
    .returning();
  if (!poslasticarnicaOffer) throw new Error('offer poslasticarnica');

  // --- verified demo buyer ---
  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  const [buyer] = await db
    .insert(buyers)
    .values({
      name: 'Demo kupac',
      email: DEMO_BUYER_EMAIL,
      passwordHash,
      phone: '+381601112233',
      emailVerifiedAt: now,
    })
    .returning();
  if (!buyer) throw new Error('buyer');

  // --- one ACTIVE reservation on the Pekara offer, through the real
  // production path (same as apps/api/src/reservation/reservation.service.ts
  // .create()) — atomic decrement + generated code + ReservationEvent, never
  // an ad-hoc status insert. This is why Pekara ends up at 2/3 remaining,
  // not 3/3: the third bag is the one this reservation is holding.
  const reservation = await db.transaction((tx) =>
    createReservationTx(tx, {
      buyerId: buyer.id,
      dailyOfferId: pekaraOffer.id,
      now,
    }),
  );
  // Re-read: the reservation just decremented Pekara's remaining count, and
  // the local `pekaraOffer` still holds the pre-decrement snapshot.
  const [pekaraOfferAfter] = await db
    .select()
    .from(dailyOffers)
    .where(eq(dailyOffers.id, pekaraOffer.id));
  if (!pekaraOfferAfter) throw new Error('offer pekara (post-reservation read)');

  console.log(
    [
      `demo seed ready for ${offerDate}:`,
      `  chain      ${chain.name} (pib ${chain.pib})`,
      `  venue      ${pekara.name} — ${pekara.address} (${pekaraOfferAfter.bagCountRemaining}/${pekaraOfferAfter.bagCountTotal} bags left @ ${pekaraOfferAfter.price} RSD)`,
      `  venue      ${poslasticarnica.name} — ${poslasticarnica.address} (${poslasticarnicaOffer.bagCountRemaining}/${poslasticarnicaOffer.bagCountTotal} bags left @ ${poslasticarnicaOffer.price} RSD)`,
      `  buyer      ${buyer.email} / ${PASSWORD}`,
      `  reservation ${reservation.id} — code ${reservation.code} — status ${reservation.status}`,
    ].join('\n'),
  );
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
