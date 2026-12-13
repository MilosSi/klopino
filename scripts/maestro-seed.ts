/* eslint-disable no-console -- CI seed script, console is its UI (dev-data pattern) */
/**
 * Deterministic seed for the Maestro S-matrix (CI emulator run). One isolated
 * buyer + venue pair PER FLOW so gestures in one flow can never disturb
 * another. Windows are RELATIVE to the run (the S8 guard kills fixed dates).
 *
 *   S2  m-s2@primer.test  → clean buyer; venue offer with an OPEN window
 *                         (reserve → code → swipe inside the flow)
 *   S5  m-s5@primer.test  → clean buyer; window starts in +3h (cutoff +1h)
 *                         → in-app cancel is ON TIME
 *   S6  m-s6@primer.test  → clean buyer; window starts in +1h (cutoff −1h)
 *                         → in-app cancel is LATE → strike
 *   S7a m-s7@primer.test  → seeded NO_SHOW reservation (marked 30min ago)
 *                         → dispute form reachable from history
 *   S8  m-s8@primer.test  → BANNED buyer (2 strikes) + a live venue offer
 *                         → banner + refused reserve
 *
 * Password everywhere: klopino-dev-123. Run against the CI database only.
 */
import argon2 from 'argon2';
import { createDbClient } from '../packages/db/src/client';
import { resolveDevDatabaseUrl } from '../packages/db/src/testing';
import {
  buyers,
  chains,
  dailyOffers,
  reservations,
  strikes,
  venues,
} from '../packages/db/src/schema';

const PASSWORD = 'klopino-dev-123';
const HOUR = 3600_000;

function belgradeToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(new Date());
}

async function main() {
  const db = createDbClient(resolveDevDatabaseUrl());
  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  const now = Date.now();
  const today = belgradeToday();

  const [chain] = await db
    .insert(chains)
    .values({ name: 'Maestro pek', pib: '87654321', registrationNumber: '87654321' })
    .returning();
  if (!chain) throw new Error('chain');

  const flows: {
    key: string;
    venueName: string;
    startInMs: number;
    endInMs: number;
    banned?: boolean;
  }[] = [
    // S2: window opened 10min ago, ends in +2h — swipe is allowed right away.
    { key: 's2', venueName: 'Maestro S2 pekara', startInMs: -10 * 60_000, endInMs: 2 * HOUR },
    // S5: cutoff (start − 2h) is +1h away → cancelling now is ON TIME.
    { key: 's5', venueName: 'Maestro S5 pekara', startInMs: 3 * HOUR, endInMs: 4 * HOUR },
    // S6: cutoff was 1h ago → cancelling now is LATE (strike).
    { key: 's6', venueName: 'Maestro S6 pekara', startInMs: 1 * HOUR, endInMs: 2 * HOUR },
    { key: 's7', venueName: 'Maestro S7 pekara', startInMs: -3 * HOUR, endInMs: -2 * HOUR },
    {
      key: 's8',
      venueName: 'Maestro S8 pekara',
      startInMs: 1 * HOUR,
      endInMs: 3 * HOUR,
      banned: true,
    },
  ];

  for (const flow of flows) {
    const [buyer] = await db
      .insert(buyers)
      .values({
        name: `Maestro ${flow.key.toUpperCase()}`,
        email: `m-${flow.key}@primer.test`,
        passwordHash,
        phone: `+3816${flow.key.replace('s', '9')}00000`,
        emailVerifiedAt: new Date(),
        ...(flow.banned
          ? { status: 'BANNED' as const, banExpiresAt: new Date(now + 30 * 24 * HOUR) }
          : {}),
      })
      .returning();
    if (!buyer) throw new Error(`buyer ${flow.key}`);

    const [venue] = await db
      .insert(venues)
      .values({
        chainId: chain.id,
        name: flow.venueName,
        type: 'BAKERY',
        address: 'Maestro ulica 1, Beograd',
        lat: 44.8125,
        lng: 20.4612,
        pib: `9${flow.key.replace('s', '9')}000000`,
        status: 'ACTIVE',
      })
      .returning();
    if (!venue) throw new Error(`venue ${flow.key}`);

    const [offer] = await db
      .insert(dailyOffers)
      .values({
        venueId: venue.id,
        date: today,
        bagCountTotal: 5,
        bagCountRemaining: 5,
        category: 'STANDARD',
        price: 400,
        status: 'PUBLISHED',
        windowStartUtc: new Date(now + flow.startInMs),
        windowEndUtc: new Date(now + flow.endInMs),
      })
      .returning();
    if (!offer) throw new Error(`offer ${flow.key}`);

    if (flow.key === 's7') {
      // The wronged buyer: a NO_SHOW marked 30min ago → disputable for ~23.5h.
      const markedAt = new Date(now - 30 * 60_000);
      const [r] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId: buyer.id,
          date: today,
          code: '7777',
          status: 'NO_SHOW',
          noShowMarkedAt: markedAt,
        })
        .returning();
      if (!r) throw new Error('s7 reservation');
      await db.insert(strikes).values({
        buyerId: buyer.id,
        reservationId: r.id,
        reason: 'NO_SHOW',
        at: markedAt,
        expiresAt: new Date(now + 90 * 24 * HOUR),
      });
    }

    if (flow.banned) {
      // Two strikes carried the ban (O5) — the Profil shows 2/2 dots.
      const [r] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId: buyer.id,
          date: today,
          code: '8888',
          status: 'NO_SHOW',
          noShowMarkedAt: new Date(now - 2 * HOUR),
        })
        .returning();
      if (!r) throw new Error('s8 reservation');
      for (const back of [2, 1]) {
        await db.insert(strikes).values({
          buyerId: buyer.id,
          reservationId: r.id,
          reason: 'NO_SHOW',
          at: new Date(now - back * HOUR),
          expiresAt: new Date(now + 90 * 24 * HOUR),
        });
      }
    }
  }

  console.log(`maestro seed ready for ${today}: 5 buyers (m-s2..m-s8@primer.test / ${PASSWORD})`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
