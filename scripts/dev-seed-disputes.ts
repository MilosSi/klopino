/* eslint-disable no-console -- dev seed script, console is its UI (dev-data pattern) */
/**
 * Dev-DB seed for the admin Sporovi screens.
 * Creates one chain + venue with six disputes covering every UI state:
 *
 *   SLA pills   → OPEN marked 28h ago (overdue), 16h20m ago (~7h40m left,
 *                 warning), 1h45m ago (~22h15m left, neutral)
 *   resolved    → RESOLVED_BUYER, RESOLVED_VENUE, AUTO_RESOLVED_BUYER
 *   photos      → keys left NULL on purpose so the placeholder boxes render
 *
 * Re-runnable: each run creates a fresh chain/venue/buyers batch (suffixed
 * with the run minute) — cheap dev data, prune by hand if it annoys you.
 * Run: cd packages/db && pnpm exec tsx ../../scripts/dev-seed-disputes.ts
 */
import argon2 from 'argon2';
import { createDbClient } from '../packages/db/src/client';
import { resolveDevDatabaseUrl } from '../packages/db/src/testing';
import {
  buyers,
  chains,
  dailyOffers,
  disputes,
  reservations,
  strikes,
  venues,
} from '../packages/db/src/schema';

const PASSWORD = 'klopino-dev-123';
const HOUR = 3600_000;
const MIN = 60_000;

function belgradeDay(offsetMs: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(
    new Date(Date.now() + offsetMs),
  );
}

async function main() {
  const db = createDbClient(resolveDevDatabaseUrl());
  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  const now = Date.now();
  const tag = String(Math.floor(now / 1000) % 1_000_000).padStart(6, '0');

  const [chain] = await db
    .insert(chains)
    .values({
      name: `Uzorak d.o.o. (dev ${tag})`,
      pib: `10${tag}00`,
      registrationNumber: `20${tag}0`,
    })
    .returning();
  if (!chain) throw new Error('chain');

  const [venue] = await db
    .insert(venues)
    .values({
      chainId: chain.id,
      name: 'Pekara Uzorak — Njegoševa 42',
      type: 'BAKERY',
      address: 'Njegoševa 42, Beograd',
      lat: 44.7995,
      lng: 20.4691,
      pib: `11${tag}00`,
      status: 'ACTIVE',
    })
    .returning();
  if (!venue) throw new Error('venue');

  const cases: {
    key: string;
    buyerName: string;
    phoneTail: string;
    markedAgoMs: number;
    status: 'OPEN' | 'RESOLVED_BUYER' | 'RESOLVED_VENUE' | 'AUTO_RESOLVED_BUYER';
    description: string | null;
  }[] = [
    {
      key: 'overdue',
      buyerName: 'Ana Anić',
      phoneTail: '12',
      markedAgoMs: 28 * HOUR,
      status: 'OPEN',
      description:
        'Preuzela sam kesu u 20:10, platila 400 RSD na kasi i dobila račun koji sam okačila. Prodavac nije skenirao moj kod, rekao je da nije potrebno.',
    },
    {
      key: 'warning',
      buyerName: 'Bojan Bojanić',
      phoneTail: '47',
      markedAgoMs: 16 * HOUR + 20 * MIN,
      status: 'OPEN',
      description: 'Platio sam na kasi, račun je u prilogu. Radnica je rekla da je sve u redu.',
    },
    {
      key: 'fresh',
      buyerName: 'Jelena Petrović',
      phoneTail: '03',
      markedAgoMs: 1 * HOUR + 45 * MIN,
      status: 'OPEN',
      description: 'Kesa preuzeta na vreme, imam fiskalni račun.',
    },
    {
      key: 'won',
      buyerName: 'Miloš Ilić',
      phoneTail: '88',
      markedAgoMs: 7 * 24 * HOUR,
      status: 'RESOLVED_BUYER',
      description: 'Račun prilažem, kod nije skeniran.',
    },
    {
      key: 'lost',
      buyerName: 'Sara Nikolić',
      phoneTail: '21',
      markedAgoMs: 9 * 24 * HOUR,
      status: 'RESOLVED_VENUE',
      description: 'Mislim da sam preuzela, račun ne mogu da nađem.',
    },
    {
      key: 'auto',
      buyerName: 'Nikola Đorđević',
      phoneTail: '55',
      markedAgoMs: 11 * 24 * HOUR,
      status: 'AUTO_RESOLVED_BUYER',
      description: null,
    },
  ];

  const offersByDay = new Map<string, typeof dailyOffers.$inferSelect>();
  for (const [caseIndex, c] of cases.entries()) {
    const [buyer] = await db
      .insert(buyers)
      .values({
        name: c.buyerName,
        email: `spor-${c.key}-${tag}@primer.test`,
        passwordHash,
        phone: `+38161234${tag.slice(0, 3)}${c.phoneTail}`,
        emailVerifiedAt: new Date(),
      })
      .returning();
    if (!buyer) throw new Error(`buyer ${c.key}`);

    const markedAt = new Date(now - c.markedAgoMs);
    const windowEnd = new Date(markedAt.getTime() - 1 * HOUR);
    const windowStart = new Date(windowEnd.getTime() - 1 * HOUR);
    const day = belgradeDay(-c.markedAgoMs - 2 * HOUR);

    // One offer per venue per day (daily_offers_venue_day) — reuse within the run.
    let offer = offersByDay.get(day);
    if (!offer) {
      const [inserted] = await db
        .insert(dailyOffers)
        .values({
          venueId: venue.id,
          date: day,
          bagCountTotal: 5,
          bagCountRemaining: 0,
          category: 'STANDARD',
          price: 400,
          status: 'CLOSED',
          windowStartUtc: windowStart,
          windowEndUtc: windowEnd,
        })
        .returning();
      if (!inserted) throw new Error(`offer ${c.key}`);
      offer = inserted;
      offersByDay.set(day, offer);
    }

    const resolvedBuyer = c.status === 'RESOLVED_BUYER' || c.status === 'AUTO_RESOLVED_BUYER';
    const [reservation] = await db
      .insert(reservations)
      .values({
        dailyOfferId: offer.id,
        venueId: venue.id,
        buyerId: buyer.id,
        date: day,
        code: `${9 - caseIndex}${tag.slice(3)}`,
        status: resolvedBuyer ? 'COLLECTED' : 'NO_SHOW',
        noShowMarkedAt: markedAt,
      })
      .returning();
    if (!reservation) throw new Error(`reservation ${c.key}`);

    const strikeDeleted = resolvedBuyer
      ? { deletedAt: new Date(markedAt.getTime() + 3 * HOUR) }
      : {};
    await db.insert(strikes).values({
      buyerId: buyer.id,
      reservationId: reservation.id,
      reason: 'NO_SHOW',
      at: markedAt,
      expiresAt: new Date(markedAt.getTime() + 90 * 24 * HOUR),
      ...strikeDeleted,
    });

    const openedAt = new Date(markedAt.getTime() + 40 * MIN);
    await db.insert(disputes).values({
      reservationId: reservation.id,
      openedAt,
      status: c.status,
      buyerDescription: c.description,
      ...(c.status === 'OPEN'
        ? {}
        : {
            resolvedBy: c.status === 'AUTO_RESOLVED_BUYER' ? null : 'dev-admin',
            resolvedAt: new Date(openedAt.getTime() + 5 * HOUR),
            notes: c.status === 'RESOLVED_BUYER' ? 'QR provera potvrdila račun' : null,
          }),
    });
  }

  console.log(`dev dispute seed ready (batch ${tag}): 3 open (overdue/warning/fresh) + 3 resolved`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
