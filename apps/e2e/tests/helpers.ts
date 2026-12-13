import type { Page } from '@playwright/test';
import argon2 from 'argon2';
import { createDbClient } from '@so/db/client';
import { resolveTestDatabaseUrl, truncateTestTables } from '@so/db/testing';
import {
  buyers,
  chains,
  dailyOffers,
  disputes,
  reservations,
  strikes,
  userVenues,
  users,
  venues,
} from '@so/db/schema';

/**
 * Direct seeding against the TEST database — the buyer app is native (not driven
 * by Playwright), so the buyer side of the scenarios (the reservation) is planted here;
 * the venue side runs through the real UI.
 */
// playwright.config.ts loads .env.test and validates TEST_DATABASE_URL first.
export const db = createDbClient(resolveTestDatabaseUrl(), {
  // TRUNCATE … CASCADE notices are expected chatter, not signal.
  onnotice: () => undefined,
});

export const WORKER_EMAIL = 'radnik.e2e@x.test';
export const WORKER_PASSWORD = 'klopino-e2e-123';
export const ADMIN_EMAIL = 'admin.e2e@x.test';
export const ADMIN_PASSWORD = 'klopino-e2e-admin-123';
export const BUYER_EMAIL = 'kupac@primer.test';
export const BUYER_PASSWORD = 'klopino-e2e-kupac-123';

// Explicit TRUNCATE list — every mutable table named outright, not left to
// CASCADE (cron_runs has NO foreign keys, so it would NEVER be cleared via
// CASCADE and heartbeat rows would leak between tests). bag_category_limits is
// deliberately absent: it is seeded platform data, not test state.
export async function resetDb(): Promise<void> {
  await truncateTestTables(db, [
    'chains',
    'venues',
    'users',
    'user_venues',
    'audit_events',
    'buyers',
    'daily_offers',
    'reservations',
    'reservation_events',
    'billing_items',
    'strikes',
    'disputes',
    'ratings',
    'invoices',
    'offer_templates',
    'push_tokens',
    'priority_tokens',
    'venue_notes',
    'cron_runs',
  ]);
}

/** One chain + venue + logged-in-able worker + buyer — the register fixture. */
export async function seedRegister() {
  const [chain] = await db
    .insert(chains)
    .values({ name: 'Pekara Primer', pib: '96000001', registrationNumber: '96000001' })
    .returning();
  if (!chain) throw new Error('chain');
  // Seeded venue is OUT of trial (mirrors packages/db/src/seed.ts) so
  // BAG_FEE billing assertions never silently hit the trial gate.
  // A WEEK in the past, not "now − 1 ms": the fee gate keys on the
  // BAG's day (offer windowStartUtc), and specs seed windows that opened up
  // to hours ago — those must still fall AFTER the trial end to bill.
  // trialStartedAt is stamped 30 days before it so
  // this row looks like a genuinely decided historical trial, not a
  // zero-length one — mirrors packages/db/src/seed.ts.
  const trialEndsAt = new Date(Date.now() - 7 * 86_400_000);
  const trialStartedAt = new Date(trialEndsAt.getTime() - 30 * 86_400_000);
  const [venue] = await db
    .insert(venues)
    .values({
      chainId: chain.id,
      name: 'Pekara Primer — Vračar',
      type: 'BAKERY',
      address: 'Njegoševa 1, Beograd',
      lat: 44.8,
      lng: 20.47,
      trialEndsAt,
      trialStartedAt,
    })
    .returning();
  if (!venue) throw new Error('venue');
  const passwordHash = await argon2.hash(WORKER_PASSWORD, { type: argon2.argon2id });
  const [worker] = await db
    .insert(users)
    .values({
      chainId: chain.id,
      email: WORKER_EMAIL,
      passwordHash,
      name: 'Radnik Za Kasom',
      role: 'VENUE_STAFF',
    })
    .returning();
  if (!worker) throw new Error('worker');
  await db.insert(userVenues).values({ userId: worker.id, venueId: venue.id });
  const buyerPasswordHash = await argon2.hash(BUYER_PASSWORD, { type: argon2.argon2id });
  const [buyer] = await db
    .insert(buyers)
    .values({
      name: 'Kupac Testni',
      email: BUYER_EMAIL,
      passwordHash: buyerPasswordHash,
      phone: '+381607654321',
      emailVerifiedAt: new Date(),
    })
    .returning();
  if (!buyer) throw new Error('buyer');
  return { chain, venue, worker, buyer };
}

type SeedOfferOpts = {
  category?: (typeof dailyOffers.$inferInsert)['category'];
  price?: number;
  bagCountTotal?: number;
  bagCountRemaining?: number;
  /** Belgrade calendar date (YYYY-MM-DD); defaults to today. S8 seeds yesterday. */
  date?: string;
};

/** A calendar date in Europe/Belgrade, `offsetDays` from today (negative = past). */
export function belgradeDate(offsetDays = 0): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(
    new Date(Date.now() + offsetDays * 86_400_000),
  );
}

/** Today's PUBLISHED offer; window relative to now (minutes). Defaults: STANDARD/400/5/2. */
export async function seedOffer(
  venueId: string,
  windowStartMin: number,
  windowEndMin: number,
  opts: SeedOfferOpts = {},
) {
  const today = opts.date ?? belgradeDate();
  const now = Date.now();
  const [offer] = await db
    .insert(dailyOffers)
    .values({
      venueId,
      category: opts.category ?? 'STANDARD',
      date: today,
      bagCountTotal: opts.bagCountTotal ?? 5,
      bagCountRemaining: opts.bagCountRemaining ?? 2,
      price: opts.price ?? 400,
      windowStartUtc: new Date(now + windowStartMin * 60_000),
      windowEndUtc: new Date(now + windowEndMin * 60_000),
      status: 'PUBLISHED',
    })
    .returning();
  if (!offer) throw new Error('offer');
  return offer;
}

export async function seedReservation(
  offer: { id: string; venueId: string; date: string },
  buyerId: string,
  code: string,
) {
  const [reservation] = await db
    .insert(reservations)
    .values({
      dailyOfferId: offer.id,
      venueId: offer.venueId,
      buyerId,
      date: offer.date,
      code,
      status: 'RESERVED',
    })
    .returning();
  if (!reservation) throw new Error('reservation');
  return reservation;
}

/** Platform admin (role ADMIN, chainId NULL — DB CHECK allows exactly that). */
export async function seedAdmin() {
  const passwordHash = await argon2.hash(ADMIN_PASSWORD, { type: argon2.argon2id });
  const [admin] = await db
    .insert(users)
    .values({
      chainId: null,
      email: ADMIN_EMAIL,
      passwordHash,
      name: 'Admin Platforme',
      role: 'ADMIN',
    })
    .returning();
  if (!admin) throw new Error('admin');
  return admin;
}

/**
 * A NO_SHOW reservation + the strike the mark created — WITHOUT a dispute.
 * S7a builds on this (the buyer then opens the dispute through the real API);
 * S8 uses it for the seeded-yesterday strike. Mark defaults to 2h ago (inside
 * the 24h dispute window); strike expiry = mark + 90 days (domain rule).
 */
export async function seedNoShow(
  offer: { id: string; venueId: string; date: string },
  buyerId: string,
  code: string,
  opts: { noShowMarkedMsAgo?: number } = {},
) {
  const noShowMarkedAt = new Date(Date.now() - (opts.noShowMarkedMsAgo ?? 2 * 3600_000));
  const [reservation] = await db
    .insert(reservations)
    .values({
      dailyOfferId: offer.id,
      venueId: offer.venueId,
      buyerId,
      date: offer.date,
      code,
      status: 'NO_SHOW',
      noShowMarkedAt,
    })
    .returning();
  if (!reservation) throw new Error('reservation');
  const [strike] = await db
    .insert(strikes)
    .values({
      buyerId,
      reservationId: reservation.id,
      reason: 'NO_SHOW',
      at: noShowMarkedAt,
      expiresAt: new Date(noShowMarkedAt.getTime() + 90 * 86_400_000),
    })
    .returning();
  if (!strike) throw new Error('strike');
  return { reservation, strike };
}

/**
 * The S7 fixture on top of a NO_SHOW reservation: the strike the no-show
 * created plus an OPEN dispute (no-show marked 2h ago, dispute opened 1h ago —
 * safely inside the 24h decision window). Same shape as the API-level seed in
 * apps/api/test/admin-dispute.e2e-spec.ts.
 */
export async function seedNoShowDispute(
  offer: { id: string; venueId: string; date: string },
  buyerId: string,
  code: string,
  buyerDescription: string,
) {
  const now = Date.now();
  const { reservation, strike } = await seedNoShow(offer, buyerId, code);
  const [dispute] = await db
    .insert(disputes)
    .values({
      reservationId: reservation.id,
      status: 'OPEN',
      openedAt: new Date(now - 3600_000),
      buyerDescription,
    })
    .returning();
  if (!dispute) throw new Error('dispute');
  return { reservation, strike, dispute };
}

// ---------------------------------------------------------------------------
// Buyer API mini-client — the buyer app is native, so buyer actions in
// e2e go through the REAL API on :3100 (bearer auth), never through a browser.
// ---------------------------------------------------------------------------

const API_URL = 'http://localhost:3100';

async function apiFetch(path: string, init: RequestInit): Promise<unknown> {
  const res = await fetch(`${API_URL}${path}`, init);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${init.method ?? 'GET'} ${path} -> ${res.status}: ${text}`);
  }
  return text.length > 0 ? (JSON.parse(text) as unknown) : undefined;
}

/** POST /auth/buyer/login with the seeded buyer credentials; returns the bearer access token. */
export async function buyerLogin(): Promise<string> {
  const body = await apiFetch('/auth/buyer/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: BUYER_EMAIL, password: BUYER_PASSWORD }),
  });
  const tokens = body as { accessToken?: unknown };
  if (typeof tokens.accessToken !== 'string' || tokens.accessToken.length === 0) {
    throw new Error(`buyer login returned no accessToken: ${JSON.stringify(body)}`);
  }
  return tokens.accessToken;
}

/** POST /reservations — the real reserve flow (atomic decrement, code minted server-side). */
export async function buyerReserve(
  token: string,
  dailyOfferId: string,
): Promise<{ id: string; code: string }> {
  const body = await apiFetch('/reservations', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ dailyOfferId }),
  });
  const reservation = body as { id?: unknown; code?: unknown };
  if (typeof reservation.id !== 'string' || typeof reservation.code !== 'string') {
    throw new Error(`reserve returned unexpected body: ${JSON.stringify(body)}`);
  }
  return { id: reservation.id, code: reservation.code };
}

/** POST /reservations/:id/cancel — on-time vs late is decided server-side. */
export async function buyerCancel(token: string, reservationId: string): Promise<void> {
  await apiFetch(`/reservations/${reservationId}/cancel`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
  });
}

/** Minimal PNG (signature + IHDR) — image-size reads real dimensions from it. */
function pngBytes(width: number, height: number): Uint8Array<ArrayBuffer> {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'ascii');
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr[16] = 8; // bit depth
  ihdr[17] = 6; // color type RGBA
  // Copy into a plain ArrayBuffer-backed view — Blob refuses Buffer's
  // ArrayBufferLike typing under strict TS.
  const out = new Uint8Array(signature.length + ihdr.length);
  out.set(signature);
  out.set(ihdr, signature.length);
  return out;
}

/**
 * The REAL buyer dispute-open sequence (S7a, mirrors the mobile client):
 * 1. POST /me/disputes/upload-url → presigned POST target (buyer-namespaced key)
 * 2. multipart POST of the receipt bytes to that target (mock storage ingest)
 * 3. POST /reservations/:id/dispute with the key (+ description) → OPEN dispute
 */
export async function buyerOpenDispute(
  token: string,
  reservationId: string,
  description: string,
): Promise<{ id: string; status: string }> {
  const auth = { authorization: `Bearer ${token}` };
  const presigned = await apiFetch('/me/disputes/upload-url', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...auth },
    body: JSON.stringify({ contentType: 'image/png', ext: 'png' }),
  });
  const target = presigned as { url?: unknown; fields?: unknown; key?: unknown };
  if (
    typeof target.url !== 'string' ||
    typeof target.key !== 'string' ||
    typeof target.fields !== 'object' ||
    target.fields === null
  ) {
    throw new Error(`upload-url returned unexpected body: ${JSON.stringify(presigned)}`);
  }
  // Bytes go straight to storage (never through the API), exactly like the app.
  const form = new FormData();
  for (const [field, value] of Object.entries(target.fields)) {
    if (typeof value === 'string') form.append(field, value);
  }
  form.append('file', new Blob([pngBytes(300, 300)], { type: 'image/png' }), 'racun.png');
  const upload = await fetch(target.url, { method: 'POST', body: form });
  if (!upload.ok) {
    throw new Error(`receipt upload -> ${upload.status}: ${await upload.text()}`);
  }
  const opened = await apiFetch(`/reservations/${reservationId}/dispute`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...auth },
    body: JSON.stringify({ receiptPhotoKey: target.key, description }),
  });
  const dispute = opened as { id?: unknown; status?: unknown };
  if (typeof dispute.id !== 'string' || typeof dispute.status !== 'string') {
    throw new Error(`dispute open returned unexpected body: ${JSON.stringify(opened)}`);
  }
  return { id: dispute.id, status: dispute.status };
}

/** Log the worker in — VENUE_STAFF lands straight on the day screen. */
export async function loginAsWorker(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(WORKER_EMAIL);
  await page.getByLabel('Lozinka', { exact: false }).first().fill(WORKER_PASSWORD);
  await page.getByRole('button', { name: 'Prijava', exact: true }).click();
  await page.waitForURL('**/venue');
}

/** Log the platform admin in — role ADMIN lands on /admin, not /venue. */
export async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(ADMIN_EMAIL);
  await page.getByLabel('Lozinka', { exact: false }).first().fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Prijava', exact: true }).click();
  await page.waitForURL('**/admin');
}
