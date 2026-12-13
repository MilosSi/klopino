// apps/e2e/load/reserve-race.mjs — load sanity: N buyers race for B bags.
//
// Runs INSIDE the deployed API image on the server (it reuses the image's
// @so/db, argon2, jsonwebtoken and the stack's .env: DATABASE_URL,
// JWT_ACCESS_SECRET) — nothing extra is installed anywhere. One-off:
//
//   scp apps/e2e/load/reserve-race.mjs deploy@<SERVER_HOST>:/srv/klopino/load/
//   ssh deploy@<SERVER_HOST> 'cd /srv/klopino/staging && docker compose run --rm --no-deps \
//     -v /srv/klopino/load/reserve-race.mjs:/app/load.mjs api node /app/load.mjs'
//
// What it does (STAGING ONLY — it refuses when SENTRY_ENVIRONMENT/ENV says prod):
//   1. seeds a throw-away chain + venue (out of trial) + one PUBLISHED offer
//      with BAGS bags, and BUYERS verified buyers (inserted directly: the real
//      register flow is rate-limited 5/min/IP and mails every address);
//   2. mints a real access token per buyer (same claims/secret as the API);
//   3. fires BUYERS concurrent `POST /reservations` at the api container over
//      the compose network, each with a distinct X-Forwarded-For so the
//      per-IP throttler (100/min) sees 100 clients — this header is honoured
//      only because the call bypasses Caddy (TRUST_PROXY=1 trusts one hop;
//      from the internet Caddy overwrites it), so it is not a bypass;
//   4. asserts exactly BAGS × 201, (BUYERS − BAGS) × 409 RESERVATION_SOLD_OUT,
//      zero 5xx, DB bag_count_remaining = 0 and exactly BAGS live reservations;
//      prints p50/p95/max latency;
//   5. deletes its own synthetic rows (LOAD_CLEANUP=false keeps them).
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { createDbClient } from '@so/db/client';
import {
  buyers,
  chains,
  dailyOffers,
  reservationEvents,
  reservations,
  venues,
} from '@so/db/schema';

const env = (name, fallback) => process.env[name]?.trim() || fallback;
const required = (name) => {
  const v = env(name);
  if (!v) {
    process.stderr.write(`reserve-race: ${name} is required\n`);
    process.exit(2);
  }
  return v;
};

const DATABASE_URL = required('DATABASE_URL');
const JWT_SECRET = required('JWT_ACCESS_SECRET');
const API_URL = env('LOAD_API_URL', 'http://api:3000');
const BUYERS = Number(env('LOAD_BUYERS', '100'));
const BAGS = Number(env('LOAD_BAGS', '5'));
const CLEANUP = env('LOAD_CLEANUP', 'true') !== 'false';
if (env('ENV') === 'prod' || env('SENTRY_ENVIRONMENT') === 'production') {
  process.stderr.write('reserve-race: refusing to run against production\n');
  process.exit(3);
}

const runId = `${Date.now().toString(36)}`;
const pib = `9${String(Date.now()).slice(-7)}`; // 8 digits like the real ones
const db = createDbClient(DATABASE_URL, { max: 4 });
const percentile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

let chainId, venueId, offerId;
let buyerIds = [];
try {
  // ---- 1. seed -------------------------------------------------------------
  const [chain] = await db
    .insert(chains)
    .values({ name: `LOAD ${runId}`, pib, registrationNumber: pib })
    .returning({ id: chains.id });
  chainId = chain.id;
  const [venue] = await db
    .insert(venues)
    .values({
      chainId,
      name: `LOAD venue ${runId}`,
      type: 'BAKERY',
      address: 'Load Test 1, Beograd',
      lat: 44.8,
      lng: 20.47,
      pib,
      trialEndsAt: new Date(Date.now() - 7 * 86_400_000),
    })
    .returning({ id: venues.id });
  venueId = venue.id;
  const now = Date.now();
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(
    new Date(now),
  );
  const [offer] = await db
    .insert(dailyOffers)
    .values({
      venueId,
      category: 'STANDARD',
      date,
      bagCountTotal: BAGS,
      bagCountRemaining: BAGS,
      price: 400,
      windowStartUtc: new Date(now + 30 * 60_000),
      windowEndUtc: new Date(now + 120 * 60_000),
      status: 'PUBLISHED',
    })
    .returning({ id: dailyOffers.id });
  offerId = offer.id;

  const passwordHash = await argon2.hash(`load-${runId}-pw`, { type: argon2.argon2id });
  const rows = Array.from({ length: BUYERS }, (_, i) => ({
    name: `Load Buyer ${i}`,
    email: `load-${runId}-${i}@load.invalid`,
    passwordHash,
    phone: `+38160${String(1000000 + i).slice(-7)}`,
    emailVerifiedAt: new Date(),
  }));
  buyerIds = (await db.insert(buyers).values(rows).returning({ id: buyers.id })).map((r) => r.id);
  const tokens = buyerIds.map((sub) =>
    jwt.sign({ sub, kind: 'BUYER' }, JWT_SECRET, { expiresIn: '10m' }),
  );
  process.stdout.write(
    `seeded chain/venue/offer(${BAGS} bags) + ${BUYERS} verified buyers (run ${runId})\n`,
  );

  // ---- 2. race -------------------------------------------------------------
  const t0 = performance.now();
  const results = await Promise.all(
    tokens.map(async (token, i) => {
      const started = performance.now();
      try {
        const res = await fetch(`${API_URL}/reservations`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
            'x-forwarded-for': `10.77.${Math.floor(i / 250)}.${(i % 250) + 1}`,
          },
          body: JSON.stringify({ dailyOfferId: offerId }),
        });
        const text = await res.text();
        let code = null;
        try {
          code = JSON.parse(text).code ?? null;
        } catch {
          /* non-JSON body (should not happen) */
        }
        return { status: res.status, code, ms: performance.now() - started };
      } catch (error) {
        return { status: 0, code: String(error), ms: performance.now() - started };
      }
    }),
  );
  const wall = performance.now() - t0;

  // ---- 3. assert -----------------------------------------------------------
  const count = (pred) => results.filter(pred).length;
  const created = count((r) => r.status === 201);
  const soldOut = count((r) => r.status === 409 && r.code === 'RESERVATION_SOLD_OUT');
  const server5xx = count((r) => r.status >= 500 || r.status === 0);
  const other = results.filter(
    (r) => r.status !== 201 && !(r.status === 409 && r.code === 'RESERVATION_SOLD_OUT'),
  );
  const latencies = results.map((r) => r.ms).sort((a, b) => a - b);
  const [dbOffer] = await db
    .select({ remaining: dailyOffers.bagCountRemaining })
    .from(dailyOffers)
    .where(eq(dailyOffers.id, offerId));
  const [live] = await db
    .select({ n: sql`count(*)::int` })
    .from(reservations)
    .where(and(eq(reservations.dailyOfferId, offerId), eq(reservations.status, 'RESERVED')));

  const summary = {
    runId,
    buyers: BUYERS,
    bags: BAGS,
    created,
    soldOut,
    server5xx,
    otherStatuses: other.map((r) => `${r.status}:${r.code}`).slice(0, 10),
    dbRemaining: dbOffer.remaining,
    dbLiveReservations: live.n,
    latencyMs: {
      p50: Math.round(percentile(latencies, 50)),
      p95: Math.round(percentile(latencies, 95)),
      max: Math.round(latencies[latencies.length - 1]),
      wallClock: Math.round(wall),
    },
  };
  const ok =
    created === BAGS &&
    soldOut === BUYERS - BAGS &&
    server5xx === 0 &&
    dbOffer.remaining === 0 &&
    live.n === BAGS;
  process.stdout.write(`${JSON.stringify({ ok, ...summary }, null, 2)}\n`);
  process.exitCode = ok ? 0 : 1;
} finally {
  // ---- 4. cleanup (own synthetic rows only; staging) -----------------------
  if (CLEANUP && offerId) {
    const ids = db
      .select({ id: reservations.id })
      .from(reservations)
      .where(eq(reservations.dailyOfferId, offerId));
    await db.delete(reservationEvents).where(inArray(reservationEvents.reservationId, ids));
    await db.delete(reservations).where(eq(reservations.dailyOfferId, offerId));
    await db.delete(dailyOffers).where(eq(dailyOffers.id, offerId));
    await db.delete(venues).where(eq(venues.id, venueId));
    await db.delete(chains).where(eq(chains.id, chainId));
    if (buyerIds.length) await db.delete(buyers).where(inArray(buyers.id, buyerIds));
    process.stdout.write('cleanup done\n');
  } else if (offerId) {
    process.stdout.write(`kept rows: chain ${chainId} offer ${offerId} (LOAD_CLEANUP=false)\n`);
  }
  await db.$client.end();
}
