/**
 * DEV-ONLY demo data top-up. Idempotent: wipes and regenerates offers,
 * reservations and billing items for the demo venues, sets real password
 * hashes on the seeded staff accounts, and builds ~5 weeks of history so the
 * Pregled dashboard (trend, weekday averages, deltas, attention signals) has
 * something to show. Run AFTER `pnpm --filter @so/db db:seed`:
 *
 *   cd packages/db && pnpm exec tsx ../../scripts/dev-data.ts
 *
 * Demo state it produces:
 * - accounts owner@pekaraprimer.test / radnik@pekaraprimer.test, password klopino-dev-123
 * - Vračar: today's window ended 5 min ago (grace → countdown + no-show visible),
 *   codes 4217/9038 waiting, 5561 collected, 7710 cancelled, 3345 no-show
 * - Stari grad: window still open, code 8824 waiting (buyer phone …4321)
 * - Zemun: history but NO offer today → "Traži pažnju" signal + table pill
 * - „Dobar kutak" chain: 3 venues of the other types with future-window
 *   offers TODAY, so the buyer app's Discovery has a live, varied list
 */
import argon2 from 'argon2';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { createDbClient } from '../packages/db/src/client';
import { resolveDevDatabaseUrl } from '../packages/db/src/testing';
import { deleteDemoVenueHistory } from './lib/demo-history';
import {
  billingItems,
  buyers,
  chainPricing,
  chains,
  dailyOffers,
  invoices,
  priorityTokens,
  pushEvents,
  ratings,
  reservations,
  venueFollows,
  strikes,
  userVenues,
  users,
  venues,
} from '../packages/db/src/schema';

async function main() {
  const db = createDbClient(resolveDevDatabaseUrl());

  const hash = await argon2.hash('klopino-dev-123', { type: argon2.argon2id });
  for (const email of ['radnik@pekaraprimer.test', 'owner@pekaraprimer.test']) {
    await db.update(users).set({ passwordHash: hash }).where(eq(users.email, email));
  }

  const [vracar] = await db.select().from(venues).where(eq(venues.name, 'Pekara Primer — Vračar'));
  const [stariGrad] = await db
    .select()
    .from(venues)
    .where(eq(venues.name, 'Pekara Primer — Stari grad'));
  if (!vracar || !stariGrad) throw new Error('seed venues missing — run db:seed first');

  // Pin the chain prices to the demo amounts so the statement PROJECTION
  // (chain fee) always matches the booked history items below (80 / 1000).
  await db
    .update(chains)
    .set({ bagFee: 80, monthlyFeePerVenue: 1000 })
    .where(eq(chains.id, vracar.chainId));

  // Third venue with history but NO offer today → a real "Traži pažnju" signal.
  let [zemun] = await db.select().from(venues).where(eq(venues.name, 'Pekara Primer — Zemun'));
  if (!zemun) {
    [zemun] = await db
      .insert(venues)
      .values({
        chainId: vracar.chainId,
        name: 'Pekara Primer — Zemun',
        type: 'BAKERY',
        address: 'Glavna 12, Zemun',
        lat: 44.8435,
        lng: 20.4012,
        pib: '10000003',
        status: 'ACTIVE',
      })
      .returning();
  }
  if (!zemun) throw new Error('zemun');

  // Three buyers for variety (email+password identity, verified so they can
  // reserve). Idempotent by email; the same dev password as staff. Phones kept for
  // the S9 suffix-lookup demo (Stari grad code 8824 → buyer phone …4321).
  const buyerSpecs = [
    { name: 'Ana Anić', email: 'ana@primer.test', phone: '+381601234567' },
    { name: 'Bojan Bojanić', email: 'bojan@primer.test', phone: '+381607654321' },
    { name: 'Vera Verić', email: 'vera@primer.test', phone: '+381641112233' },
  ];
  for (const spec of buyerSpecs) {
    const existing = await db.select().from(buyers).where(eq(buyers.email, spec.email));
    if (existing.length === 0) {
      await db.insert(buyers).values({ ...spec, passwordHash: hash, emailVerifiedAt: new Date() });
    }
  }
  // The venue-panel GRACE codes (4217/9038, window already over) belong to
  // DEDICATED buyers — never the three login accounts above — so a fresh mobile
  // login doesn't start with a stale-window active karta.
  const graceSpecs = [
    { name: 'Petar Perić', email: 'petar@primer.test', phone: '+381621119900' },
    { name: 'Mila Milić', email: 'mila@primer.test', phone: '+381629988776' },
  ];
  for (const spec of graceSpecs) {
    const existing = await db.select().from(buyers).where(eq(buyers.email, spec.email));
    if (existing.length === 0) {
      await db.insert(buyers).values({ ...spec, passwordHash: hash, emailVerifiedAt: new Date() });
    }
  }
  const graceBuyers = await db
    .select()
    .from(buyers)
    .where(
      inArray(
        buyers.email,
        graceSpecs.map((s) => s.email),
      ),
    );
  // SELECT order is unspecified — resolve by email, never by row position.
  const g1 = graceBuyers.find((b) => b.email === 'petar@primer.test');
  const g2 = graceBuyers.find((b) => b.email === 'mila@primer.test');
  if (!g1 || !g2) throw new Error('grace buyers missing');

  const emails = buyerSpecs.map((s) => s.email);
  // Same treatment as the staff accounts above: force the REAL dev password hash
  // (+ verified email) even when db:seed pre-created the row with a placeholder.
  await db
    .update(buyers)
    .set({ passwordHash: hash, emailVerifiedAt: new Date() })
    .where(inArray(buyers.email, emails));
  const allBuyers = await db.select().from(buyers).where(inArray(buyers.email, emails));
  // SELECT order is unspecified — resolve by email, never by row position
  // (a run once handed bojan's strike and inbox to vera).
  const b1 = allBuyers.find((b) => b.email === 'ana@primer.test');
  const b2 = allBuyers.find((b) => b.email === 'bojan@primer.test');
  const b3 = allBuyers.find((b) => b.email === 'vera@primer.test');
  if (!b1 || !b2 || !b3) throw new Error('buyers missing');

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(
    new Date(),
  );
  const now = Date.now();

  await deleteDemoVenueHistory(db, [vracar.id, stariGrad.id, zemun.id]);

  // ~4.5 months of history — covers the previous month-to-date window for the
  // Pregled deltas AND gives the mobile Istorija enough month groups for its
  // infinite scroll (3 months per page) to actually paginate.
  const shift = (days: number) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  let codeSeq = 1000;
  const historyBuyers = [b1, b2, b3];
  for (let back = 135; back >= 1; back--) {
    const date = shift(-back);
    for (const [vi, venue] of [vracar, stariGrad, zemun].entries()) {
      // Stari grad only opens on weekends (template [6,7]) — skip weekdays.
      const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
      if (vi === 1 && weekday !== 0 && weekday !== 6) continue;
      // Zemun has published nothing for the last 3 days (a forgotten template — demo signal).
      if (vi === 2 && back <= 3) continue;
      const sold = 2 + ((back + vi * 3) % 4); // 2..5 kesa
      // No-shows only OUTSIDE the 90-day strike window: history flavor without
      // implying live strikes the strikes table doesn't hold.
      const noShow = back === 100 || back === 120 ? 1 : 0;
      const price = vi === 0 ? 400 : 500;
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          venueId: venue.id,
          category: 'STANDARD',
          date,
          bagCountTotal: sold + noShow + 1,
          bagCountRemaining: 1,
          price,
          windowStartUtc: new Date(`${date}T17:30:00Z`),
          windowEndUtc: new Date(`${date}T18:30:00Z`),
          status: 'PUBLISHED',
        })
        .returning();
      if (!offer) throw new Error('history offer');
      const rows = [];
      for (let k = 0; k < sold; k++) {
        const buyer = historyBuyers[k % historyBuyers.length];
        if (!buyer) continue;
        rows.push({
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId: buyer.id,
          date,
          code: String(codeSeq++),
          status: (k % 5 === 4 ? 'AUTO_CLOSED' : 'COLLECTED') as 'COLLECTED' | 'AUTO_CLOSED',
          collectedVia: 'VENUE_CODE' as const,
        });
      }
      if (noShow) {
        rows.push({
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId: b2.id,
          date,
          code: String(codeSeq++),
          status: 'NO_SHOW' as const,
          collectedVia: null,
        });
      }
      if (rows.length) await db.insert(reservations).values(rows);
      // Billing mirrors sold outcomes (80 RSD bag fee) for the fee card.
      const period = date.slice(0, 7);
      const bagFeeRows = rows
        .filter((r) => r.status === 'COLLECTED' || r.status === 'AUTO_CLOSED')
        .map(() => ({ venueId: venue.id, type: 'BAG_FEE' as const, amount: 80, period }));
      if (bagFeeRows.length) await db.insert(billingItems).values(bagFeeRows);
    }
  }

  // Monthly base fee per venue — current AND previous month (the statement
  // screen shows past months too).
  const prevPeriod = shift(-34).slice(0, 7);
  for (const venue of [vracar, stariGrad, zemun]) {
    for (const period of new Set([today.slice(0, 7), prevPeriod])) {
      await db.insert(billingItems).values({
        venueId: venue.id,
        type: 'MONTHLY_FEE',
        amount: 1000,
        period,
      });
    }
  }

  // Vračar today: window ended 5 min ago → RESERVED rows are in GRACE
  // (countdown + both actions visible); rich status mix in the list.
  const [offer1] = await db
    .insert(dailyOffers)
    .values({
      venueId: vracar.id,
      date: today,
      bagCountTotal: 6,
      bagCountRemaining: 2,
      category: 'STANDARD',
      price: 400,
      windowStartUtc: new Date(now - 65 * 60_000),
      windowEndUtc: new Date(now - 5 * 60_000),
      status: 'PUBLISHED',
    })
    .returning();
  if (!offer1) throw new Error('offer1');

  await db.insert(reservations).values([
    {
      dailyOfferId: offer1.id,
      venueId: vracar.id,
      buyerId: g1.id,
      date: today,
      code: '4217',
      status: 'RESERVED',
    },
    {
      dailyOfferId: offer1.id,
      venueId: vracar.id,
      buyerId: g2.id,
      date: today,
      code: '9038',
      status: 'RESERVED',
    },
    {
      dailyOfferId: offer1.id,
      venueId: vracar.id,
      buyerId: b3.id,
      date: today,
      code: '5561',
      status: 'COLLECTED',
      collectedVia: 'VENUE_CODE',
    },
  ]);
  // A collected bag ALWAYS carries its fee (in prod they commit in one tx) —
  // demo numbers must satisfy the same invariant the reproducibility test guards.
  await db.insert(billingItems).values({
    venueId: vracar.id,
    type: 'BAG_FEE',
    amount: 80,
    period: today.slice(0, 7),
  });
  await db.insert(reservations).values([
    {
      dailyOfferId: offer1.id,
      venueId: vracar.id,
      buyerId: b1.id,
      date: today,
      code: '7710',
      status: 'CANCELLED_ON_TIME',
    },
    {
      dailyOfferId: offer1.id,
      venueId: vracar.id,
      buyerId: b2.id,
      date: today,
      code: '3345',
      status: 'NO_SHOW',
      noShowMarkedAt: new Date(now - 2 * 60_000),
    },
  ]);
  // The marked no-show carries its strike (as the real transition would) —
  // bojan's Profil shows 1 of 2, matching the history row.
  const [noShowRow] = await db
    .select({ id: reservations.id })
    .from(reservations)
    .where(and(eq(reservations.code, '3345'), eq(reservations.venueId, vracar.id)));
  if (noShowRow) {
    await db.insert(strikes).values({
      buyerId: b2.id,
      reservationId: noShowRow.id,
      reason: 'NO_SHOW',
      at: new Date(now - 2 * 60_000),
      expiresAt: new Date(now + 90 * 86_400_000),
    });
  }

  // Profil "Tvoj učinak" reads buyers.savedMealsCount — keep the counter in
  // step with the seeded COLLECTED history (real flows increment it in-band).
  await db.execute(sql`UPDATE buyers SET saved_meals_count = (
    SELECT count(*)::int FROM reservations r
    WHERE r.buyer_id = buyers.id AND r.status = 'COLLECTED'
  )`);

  // O14 demo ratings: Vračar crosses the >=20-valid threshold (public average
  // ~4,5 + the Pouzdan badge from its clean volume), Stari grad stays under it
  // (nothing shown). Collected rows from the last 3 days stay UNRATED so the
  // star picker is live-demoable (ana/bojan/vera each have a fresh one).
  const seedRatings = async (venueId: string, take: number, starsAt: (i: number) => number) => {
    const rows = await db
      .select({ id: reservations.id, buyerId: reservations.buyerId })
      .from(reservations)
      .where(
        and(
          eq(reservations.venueId, venueId),
          eq(reservations.status, 'COLLECTED'),
          lt(reservations.date, shift(-3)),
        ),
      )
      .orderBy(desc(reservations.date))
      .limit(take);
    if (rows.length) {
      await db.insert(ratings).values(
        rows.map((row, i) => ({
          reservationId: row.id,
          buyerId: row.buyerId,
          venueId,
          stars: starsAt(i),
        })),
      );
    }
  };
  // O12 demo: Stari grad writes its OWN bag description (buyer detail shows
  // it); every other venue stays on the generic per-type fallback.
  await db
    .update(venues)
    .set({
      bagDescription:
        'Kese pakujemo pred zatvaranje: sveža peciva, pogačice i po koji burek — vikendom ume da upadne i kolač.',
    })
    .where(eq(venues.id, stariGrad.id));

  // O13 demo: bojan carries one FREE priority token (as if a venue cancelled
  // him late) + follows both Pekara Primer venues, so the Profil "Prioritet"
  // row, the Pratiš banner and the crosshair aim are all live-demoable.
  const [tokenSource] = await db
    .select({ id: reservations.id })
    .from(reservations)
    .where(eq(reservations.buyerId, b2.id))
    .limit(1);
  if (tokenSource) {
    await db
      .insert(priorityTokens)
      .values({
        buyerId: b2.id,
        source: 'LATE_VENUE_CANCEL',
        sourceReservationId: tokenSource.id,
        expiresAt: new Date(Date.now() + 25 * 86_400_000),
      })
      .onConflictDoNothing();
  }
  for (const venue of [vracar, stariGrad]) {
    await db
      .insert(venueFollows)
      .values({ buyerId: b2.id, venueId: venue.id })
      .onConflictDoNothing();
  }

  // 6×5 + 3×4 + 1×3 per ten → average ~4,6 over 26 valid ratings. Stari grad
  // crosses the threshold too — it is the venue with a LIVE offer in the demo
  // (Vračar's grace-demo window has already ended, so S8 hides it from browse
  // late in the day and its average with it).
  await seedRatings(vracar.id, 26, (i) => (i % 10 < 6 ? 5 : i % 10 < 9 ? 4 : 3));
  await seedRatings(stariGrad.id, 24, (i) => (i % 8 < 4 ? 5 : i % 8 < 7 ? 4 : 3));

  // Stari grad today: window still OPEN (ends in 40 min) → confirm only.
  const [offer2] = await db
    .insert(dailyOffers)
    .values({
      venueId: stariGrad.id,
      date: today,
      bagCountTotal: 4,
      bagCountRemaining: 3,
      category: 'STANDARD',
      price: 500,
      windowStartUtc: new Date(now - 20 * 60_000),
      windowEndUtc: new Date(now + 40 * 60_000),
      status: 'PUBLISHED',
    })
    .returning();
  if (!offer2) throw new Error('offer2');

  await db.insert(reservations).values([
    {
      dailyOfferId: offer2.id,
      venueId: stariGrad.id,
      buyerId: b3.id,
      date: today,
      code: '8824',
      status: 'RESERVED',
    },
  ]);

  // ── Mobile Discovery demo: a SECOND chain with the other venue types and
  // future-window offers TODAY, so the buyer app shows a live, varied list at
  // whatever hour the script runs. Idempotent by pib; these venues' offers are
  // wiped and re-created relative to `now`, bags untouched by any demo story
  // above (no reservations — free to reserve from the app).
  const DISCOVERY_VENUES = [
    {
      pib: '20000101',
      name: 'Kod Vuka — Dorćol',
      type: 'RESTAURANT' as const,
      address: 'Kralja Petra 44, Stari grad',
      lat: 44.8232,
      lng: 20.4572,
      price: 550,
      bags: 5,
      startMin: 120,
      endMin: 180,
    },
    {
      pib: '20000102',
      name: 'Slatka kuća — Vračar',
      type: 'PASTRY' as const,
      address: 'Makenzijeva 23, Vračar',
      lat: 44.7982,
      lng: 20.4691,
      price: 450,
      bags: 4,
      startMin: 180,
      endMin: 240,
    },
    {
      pib: '20000103',
      name: 'Market Palilula',
      type: 'MARKET' as const,
      address: 'Cvijićeva 78, Palilula',
      lat: 44.8129,
      lng: 20.4832,
      price: 350,
      bags: 6,
      startMin: 60,
      endMin: 150,
    },
  ];
  let [discoveryChain] = await db.select().from(chains).where(eq(chains.pib, '20000001'));
  if (!discoveryChain) {
    [discoveryChain] = await db
      .insert(chains)
      .values({ name: 'Dobar kutak', pib: '20000001', registrationNumber: '20000001' })
      .returning();
  }
  if (!discoveryChain) throw new Error('discovery chain');
  // this chain is the PERCENT demo — 15 % of every collected bag's offer
  // price (a 450 RSD bag books 68 RSD). Idempotent: one live row per
  // (chain, period) — the partial unique makes a re-run a no-op.
  await db
    .insert(chainPricing)
    .values({
      chainId: discoveryChain.id,
      feeModel: 'PERCENT',
      bagFee: null,
      bagFeePercentBp: 1500,
      monthlyFeePerVenue: 1000,
      validFromPeriod: '2026-01',
    })
    .onConflictDoNothing();
  for (const spec of DISCOVERY_VENUES) {
    let [venue] = await db.select().from(venues).where(eq(venues.pib, spec.pib));
    if (!venue) {
      [venue] = await db
        .insert(venues)
        .values({
          chainId: discoveryChain.id,
          name: spec.name,
          type: spec.type,
          address: spec.address,
          lat: spec.lat,
          lng: spec.lng,
          pib: spec.pib,
          status: 'ACTIVE',
        })
        .returning();
    }
    if (!venue) throw new Error(`discovery venue ${spec.name}`);
    await deleteDemoVenueHistory(db, [venue.id]);
    await db.insert(dailyOffers).values({
      venueId: venue.id,
      date: today,
      bagCountTotal: spec.bags,
      bagCountRemaining: spec.bags,
      category: 'STANDARD',
      price: spec.price,
      windowStartUtc: new Date(now + spec.startMin * 60_000),
      windowEndUtc: new Date(now + spec.endMin * 60_000),
      status: 'PUBLISHED',
    });
  }

  // ── Inbox demo: a few notifications for bojan, with REAL
  // deep-link subjects and a seen/unseen mix (watermark 3h ago). Real flows
  // write these through PushSenderService; the demo mirrors its rows.
  await db.delete(pushEvents).where(eq(pushEvents.buyerId, b2.id));
  const [marketVenue] = await db.select().from(venues).where(eq(venues.pib, '20000103'));
  const [marketOffer] = marketVenue
    ? await db
        .select()
        .from(dailyOffers)
        .where(and(eq(dailyOffers.venueId, marketVenue.id), eq(dailyOffers.date, today)))
    : [];
  const [bojanYesterday] = await db
    .select({ id: reservations.id })
    .from(reservations)
    .where(and(eq(reservations.buyerId, b2.id), eq(reservations.status, 'COLLECTED')))
    .limit(1);
  const inboxRows = [
    bojanYesterday && {
      buyerId: b2.id,
      kind: 'WINDOW_REMINDER',
      subjectId: bojanYesterday.id,
      title: 'Ostalo je još 28 min prozora',
      body: 'Pekara Primer — Vračar te čeka do 20:30. Tvoj kod je 5561.',
      createdAt: new Date(now - 26 * 3600_000),
    },
    marketOffer && {
      buyerId: b2.id,
      kind: 'OFFER_PUBLISHED',
      subjectId: marketOffer.id,
      title: 'Nove kese: Market Palilula',
      body: 'Upravo objavljeno — kese po 350 RSD, prozor uskoro. Požuri dok ima.',
      createdAt: new Date(now - 2 * 3600_000),
    },
    noShowRow && {
      buyerId: b2.id,
      kind: 'NO_SHOW_QUESTION',
      subjectId: noShowRow.id,
      title: 'Kesa te je čekala',
      body: 'Izgleda da nisi preuzeo/la kesu u lokalu Pekara Primer — Vračar. Je li sve u redu? Ako si platio/la, prijavi problem.',
      createdAt: new Date(now - 2 * 60_000),
    },
  ].filter((row): row is NonNullable<typeof row> => Boolean(row));
  if (inboxRows.length) await db.insert(pushEvents).values(inboxRows);
  // Watermark 3h ago: the reminder counts as seen, the newer two light the bell.
  await db
    .update(buyers)
    .set({ notificationsSeenAt: new Date(now - 3 * 3600_000) })
    .where(eq(buyers.id, b2.id));

  // ~20 staff accounts so the Zaposleni table shows real volume (filters,
  // pagination, sorting, mixed assignments). Idempotent: @demo.pekaraprimer.test
  // accounts are upserted (never hard-deleted — they may carry audit rows) and
  // their assignments regenerated. Two stay "Bez lokala" (bench), owners mixed in.
  const DEMO_STAFF: Array<{
    name: string;
    role: 'VENUE_OWNER' | 'VENUE_STAFF';
    at: Array<typeof vracar>;
  }> = [
    { name: 'Ana Anić', role: 'VENUE_STAFF', at: [vracar] },
    { name: 'Bojan Bojić', role: 'VENUE_OWNER', at: [vracar] },
    { name: 'Vesna Đorđević', role: 'VENUE_STAFF', at: [vracar, stariGrad] },
    { name: 'Goran Šarić', role: 'VENUE_STAFF', at: [stariGrad] },
    { name: 'Dragana Živković', role: 'VENUE_OWNER', at: [stariGrad, zemun] },
    { name: 'Đorđe Đukić', role: 'VENUE_STAFF', at: [zemun] },
    { name: 'Emilija Čolić', role: 'VENUE_STAFF', at: [zemun, vracar] },
    { name: 'Žarko Žujović', role: 'VENUE_STAFF', at: [vracar] },
    { name: 'Zorana Zečević', role: 'VENUE_STAFF', at: [stariGrad] },
    { name: 'Ivana Ilić', role: 'VENUE_STAFF', at: [zemun] },
    { name: 'Jovan Jovanović', role: 'VENUE_STAFF', at: [vracar, stariGrad, zemun] },
    { name: 'Katarina Kostić', role: 'VENUE_OWNER', at: [zemun] },
    { name: 'Lazar Lukić', role: 'VENUE_STAFF', at: [vracar] },
    { name: 'Ljubica Ljubić', role: 'VENUE_STAFF', at: [stariGrad] },
    { name: 'Marko Marković', role: 'VENUE_STAFF', at: [zemun] },
    { name: 'Nađa Nikolić', role: 'VENUE_STAFF', at: [vracar] },
    { name: 'Njegoš Novaković', role: 'VENUE_STAFF', at: [] },
    { name: 'Olga Obradović', role: 'VENUE_STAFF', at: [] },
    { name: 'Petar Petrović', role: 'VENUE_STAFF', at: [stariGrad, zemun] },
    { name: 'Ruža Radović', role: 'VENUE_STAFF', at: [vracar] },
  ];
  const emailOf = (name: string) =>
    `${name
      .toLowerCase()
      .replace(/đ/g, 'dj')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/\s+/g, '.')}@demo.pekaraprimer.test`;
  for (const person of DEMO_STAFF) {
    const email = emailOf(person.name);
    const [existing] = await db.select().from(users).where(eq(users.email, email));
    let userId = existing?.id;
    if (existing) {
      await db
        .update(users)
        .set({ name: person.name, role: person.role, passwordHash: hash, deletedAt: null })
        .where(eq(users.id, existing.id));
      await db.delete(userVenues).where(eq(userVenues.userId, existing.id));
    } else {
      const [created] = await db
        .insert(users)
        .values({
          chainId: vracar.chainId,
          email,
          name: person.name,
          role: person.role,
          passwordHash: hash,
        })
        .returning();
      userId = created?.id;
    }
    if (!userId) throw new Error(`demo staff ${email}`);
    if (person.at.length > 0) {
      await db
        .insert(userVenues)
        .values(person.at.map((venue) => ({ userId: userId as string, venueId: venue.id })));
    }
  }

  // Chain invoices for the Izveštaji screen: previous month PAID, current month
  // DRAFT. Runs LAST — totals are SUMMED from every billing item written above,
  // so the reproducibility invariant holds in demo data too.
  await db.delete(invoices).where(eq(invoices.chainId, vracar.chainId));
  const venueIds = [vracar.id, stariGrad.id, zemun.id];
  for (const [period, status] of [
    [prevPeriod, 'PAID'],
    [today.slice(0, 7), 'DRAFT'],
  ] as const) {
    const [sum] = await db
      .select({ total: sql<number>`coalesce(sum(${billingItems.amount}), 0)::int` })
      .from(billingItems)
      .where(and(inArray(billingItems.venueId, venueIds), eq(billingItems.period, period)));
    await db.insert(invoices).values({
      chainId: vracar.chainId,
      period,
      total: sum?.total ?? 0,
      status,
      issuedAt: status === 'PAID' ? new Date(now - 4 * 86_400_000) : null,
      paidAt: status === 'PAID' ? new Date(now - 2 * 86_400_000) : null,
    });
  }

  process.stdout.write(
    `dev data ready for ${today}: Vračar (grace period, 5 reservations), Stari grad (open window), Zemun (no offer today)\n`,
  );
  process.exit(0);
}

main().catch((error: unknown) => {
  process.stderr.write(String(error) + '\n');
  process.exit(1);
});
