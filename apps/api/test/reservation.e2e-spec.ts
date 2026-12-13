import { Test } from '@nestjs/testing';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  billingItems,
  buyers,
  chains,
  dailyOffers,
  pushEvents,
  reservationEvents,
  reservations,
  strikes,
  venues,
} from '@so/db/schema';
import { buyerValues } from './fixtures';
import { eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { AppModule } from './../src/app.module';
import { DB_CLIENT } from './../src/db/db.module';
import { ReservationService } from './../src/reservation/reservation.service';

function first<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (!row) throw new Error(`expected a ${what}`);
  return row;
}

let phoneSeq = 0;
const nextPhone = (): string => `+38160${String(phoneSeq++).padStart(7, '0')}`;

// Needs Postgres + migrations: runs under `pnpm test:db` (RUN_DB_TESTS=1, the CI db job).
describe.skipIf(!process.env.RUN_DB_TESTS)(
  'ReservationService (e2e, DB)',
  () => {
    let db: DbClient;
    let service: ReservationService;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      db = moduleRef.get<DbClient>(DB_CLIENT);
      service = moduleRef.get(ReservationService);
    });

    // Start each test from a clean slate so a leftover phone/code from a prior
    // run can't collide, and the global auto-close sweep can't see stray rows.
    beforeEach(async () => {
      await truncateTestTables(db, [
        'chains',
        'venues',
        'users',
        'user_venues',
        'buyers',
        'daily_offers',
        'reservations',
        'reservation_events',
        'billing_items',
        'strikes',
      ]);
    });

    async function newChainId(): Promise<string> {
      const chain = first(
        await db
          .insert(chains)
          .values({
            name: 'Res Chain',
            pib: `79${String(phoneSeq).padStart(6, '0')}`,
            registrationNumber: `89${String(phoneSeq).padStart(6, '0')}`,
          })
          .returning(),
        'chain',
      );
      return chain.id;
    }

    async function seedReserved(
      // null = no trial (billable); a future date silences fees.
      trialEndsAt: Date | null = null,
    ): Promise<{
      venueId: string;
      reservationId: string;
    }> {
      const venue = first(
        await db
          .insert(venues)
          .values({
            chainId: await newChainId(),
            name: 'Res Test',
            type: 'BAKERY',
            address: 'Testna 1',
            lat: 44.8,
            lng: 20.4,
            pib: '71000001',
            trialEndsAt,
          })
          .returning(),
        'venue',
      );
      const offer = first(
        await db
          .insert(dailyOffers)
          .values({
            category: 'STANDARD',
            venueId: venue.id,
            date: '2026-06-15',
            bagCountTotal: 3,
            bagCountRemaining: 2,
            price: 400,
            windowStartUtc: new Date('2026-06-15T17:30:00Z'),
            windowEndUtc: new Date('2026-06-15T18:30:00Z'),
          })
          .returning(),
        'offer',
      );
      const buyer = first(
        await db
          .insert(buyers)
          .values(buyerValues({ phone: nextPhone() }))
          .returning(),
        'buyer',
      );
      const reservation = first(
        await db
          .insert(reservations)
          .values({
            dailyOfferId: offer.id,
            venueId: venue.id,
            buyerId: buyer.id,
            date: '2026-06-15',
            code: '1234',
          })
          .returning(),
        'reservation',
      );
      return { venueId: venue.id, reservationId: reservation.id };
    }

    it('collect (venue confirm) → COLLECTED, bills once, increments the venue', async () => {
      const { venueId, reservationId } = await seedReserved();

      const result = await service.apply(
        reservationId,
        { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
        new Date('2026-06-15T18:00:00Z'), // inside the collection window
      );
      expect(result.status).toBe('COLLECTED');

      const [res] = await db
        .select()
        .from(reservations)
        .where(eq(reservations.id, reservationId));
      expect(res?.status).toBe('COLLECTED');
      expect(res?.collectedVia).toBe('VENUE_CODE');

      const bills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservationId));
      expect(bills).toHaveLength(1);
      expect(bills[0]?.amount).toBe(80);

      const [venue] = await db
        .select()
        .from(venues)
        .where(eq(venues.id, venueId));
      expect(venue?.collectedBagsTotal).toBe(1);

      const events = await db
        .select()
        .from(reservationEvents)
        .where(eq(reservationEvents.reservationId, reservationId));
      expect(events.length).toBeGreaterThanOrEqual(1);
    });

    it('a re-delivered event writes nothing: no event row, no updatedAt bump, no second strike, fee, push or inventory change', async () => {
      const { reservationId, venueId } = await seedReserved();
      const snapshot = async () => ({
        reservation: first(
          await db
            .select()
            .from(reservations)
            .where(eq(reservations.id, reservationId)),
          'reservation',
        ),
        venue: first(
          await db
            .select({ collected: venues.collectedBagsTotal })
            .from(venues)
            .where(eq(venues.id, venueId)),
          'venue',
        ),
        offer: first(
          await db
            .select({ remaining: dailyOffers.bagCountRemaining })
            .from(dailyOffers)
            .innerJoin(
              reservations,
              eq(reservations.dailyOfferId, dailyOffers.id),
            )
            .where(eq(reservations.id, reservationId)),
          'offer',
        ),
        events: await db
          .select()
          .from(reservationEvents)
          .where(eq(reservationEvents.reservationId, reservationId)),
        strikes: await db
          .select()
          .from(strikes)
          .where(eq(strikes.reservationId, reservationId)),
        bills: await db
          .select()
          .from(billingItems)
          .where(eq(billingItems.reservationId, reservationId)),
        pushes: await db
          .select()
          .from(pushEvents)
          .where(eq(pushEvents.subjectId, reservationId)),
      });

      // Window ended 18:30Z; the venue marks the no-show, then taps again.
      await service.apply(
        reservationId,
        { type: 'VENUE_NO_SHOW' },
        new Date('2026-06-15T18:45:00Z'),
      );
      const before = await snapshot();
      expect(before.reservation.status).toBe('NO_SHOW');
      expect(before.events).toHaveLength(1);
      expect(before.strikes).toHaveLength(1);

      await service.apply(
        reservationId,
        { type: 'VENUE_NO_SHOW' },
        new Date('2026-06-15T18:50:00Z'),
      );
      expect(await snapshot()).toEqual(before);
    });

    it('logs every applied transition with from, to, event and actor', async () => {
      const { reservationId } = await seedReserved();
      const info = vi.spyOn(PinoLogger.prototype, 'info');
      try {
        await service.apply(
          reservationId,
          { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
          new Date('2026-06-15T18:00:00Z'),
        );
        expect(info).toHaveBeenCalledWith(
          expect.objectContaining({
            reservationId,
            event: 'VENUE_CONFIRM',
            from: 'RESERVED',
            to: 'COLLECTED',
            actor: 'VENUE',
          }),
          'reservation transition',
        );
      } finally {
        info.mockRestore();
      }
    });

    it('is idempotent: a second collect does not bill again', async () => {
      const { reservationId } = await seedReserved();

      const within = new Date('2026-06-15T18:00:00Z');
      await service.apply(
        reservationId,
        { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
        within,
      );
      await service.apply(
        reservationId,
        {
          type: 'BUYER_SWIPE',
          at: new Date('2026-06-15T18:05:00Z'),
          lat: 44.8,
          lng: 20.4,
        },
        within,
      );

      const bills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservationId));
      expect(bills).toHaveLength(1);
    });

    // ---- RESERVE create flow ----------------------------------------------

    const OFFER_DATE = '2026-06-20';

    async function seedVenueWithOffer(opts: {
      total: number;
      remaining: number;
      status?: 'PUBLISHED' | 'CLOSED';
    }): Promise<{ venueId: string; offerId: string }> {
      const venue = first(
        await db
          .insert(venues)
          .values({
            chainId: await newChainId(),
            name: 'Reserve Test',
            type: 'BAKERY',
            address: 'Testna 2',
            lat: 44.8,
            lng: 20.4,
            pib: `72${String(phoneSeq).padStart(6, '0')}`,
          })
          .returning(),
        'venue',
      );
      const offer = first(
        await db
          .insert(dailyOffers)
          .values({
            category: 'STANDARD',
            venueId: venue.id,
            date: OFFER_DATE,
            bagCountTotal: opts.total,
            bagCountRemaining: opts.remaining,
            price: 400,
            // Relative-future window: RESERVE closes at windowEnd (S8), so a
            // fixed calendar instant would expire and fail every create test.
            windowStartUtc: new Date(Date.now() - 60 * 60 * 1000),
            windowEndUtc: new Date(Date.now() + 2 * 60 * 60 * 1000),
            status: opts.status ?? 'PUBLISHED',
          })
          .returning(),
        'offer',
      );
      return { venueId: venue.id, offerId: offer.id };
    }

    async function seedBuyer(banExpiresAt?: Date): Promise<string> {
      const buyer = first(
        await db
          .insert(buyers)
          .values(
            buyerValues({
              phone: nextPhone(),
              banExpiresAt: banExpiresAt ?? null,
            }),
          )
          .returning(),
        'buyer',
      );
      return buyer.id;
    }

    async function reason(p: Promise<unknown>): Promise<string | undefined> {
      try {
        await p;
        return undefined;
      } catch (e) {
        return (e as { reason?: string }).reason;
      }
    }

    it('reserve (happy path) → RESERVED, 4-digit code, decrements, logs event', async () => {
      const { venueId, offerId } = await seedVenueWithOffer({
        total: 2,
        remaining: 2,
      });
      const buyerId = await seedBuyer();

      const created = await service.create({ buyerId, dailyOfferId: offerId });

      expect(created.status).toBe('RESERVED');
      expect(created.code).toMatch(/^\d{4}$/);
      expect(created.venueId).toBe(venueId);

      const [offer] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.id, offerId));
      expect(offer?.bagCountRemaining).toBe(1);

      const events = await db
        .select()
        .from(reservationEvents)
        .where(eq(reservationEvents.reservationId, created.id));
      expect(events).toHaveLength(1);
      expect(events[0]?.event).toBe('RESERVE');
      expect(events[0]?.actor).toBe('BUYER');
    });

    it('reserve on a sold-out offer → SOLD_OUT, no reservation, remaining unchanged', async () => {
      const { offerId } = await seedVenueWithOffer({ total: 2, remaining: 0 });
      const buyerId = await seedBuyer();

      expect(
        await reason(service.create({ buyerId, dailyOfferId: offerId })),
      ).toBe('SOLD_OUT');

      const [offer] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.id, offerId));
      expect(offer?.bagCountRemaining).toBe(0);
      const rows = await db
        .select()
        .from(reservations)
        .where(eq(reservations.dailyOfferId, offerId));
      expect(rows).toHaveLength(0);
    });

    it('reserve past the O11 daily limit → DAILY_LIMIT_REACHED, no decrement', async () => {
      const { venueId, offerId } = await seedVenueWithOffer({
        total: 9,
        remaining: 9,
      });
      const buyerId = await seedBuyer();
      await db.insert(reservations).values([
        {
          dailyOfferId: offerId,
          venueId,
          buyerId,
          date: OFFER_DATE,
          code: '1111',
        },
        {
          dailyOfferId: offerId,
          venueId,
          buyerId,
          date: OFFER_DATE,
          code: '2222',
        },
      ]);

      expect(
        await reason(service.create({ buyerId, dailyOfferId: offerId })),
      ).toBe('DAILY_LIMIT_REACHED');

      const [offer] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.id, offerId));
      expect(offer?.bagCountRemaining).toBe(9);
    });

    it('a cancelled-on-time reservation does not count toward the O11 limit', async () => {
      const { venueId, offerId } = await seedVenueWithOffer({
        total: 9,
        remaining: 9,
      });
      const buyerId = await seedBuyer();
      await db.insert(reservations).values([
        {
          dailyOfferId: offerId,
          venueId,
          buyerId,
          date: OFFER_DATE,
          code: '3333',
        },
        {
          dailyOfferId: offerId,
          venueId,
          buyerId,
          date: OFFER_DATE,
          code: '4444',
          status: 'CANCELLED_ON_TIME',
        },
      ]);

      const created = await service.create({ buyerId, dailyOfferId: offerId });
      expect(created.status).toBe('RESERVED');
    });

    it('a banned buyer cannot reserve → BUYER_BANNED', async () => {
      const { offerId } = await seedVenueWithOffer({ total: 5, remaining: 5 });
      const buyerId = await seedBuyer(new Date('2026-12-31T00:00:00Z'));

      expect(
        await reason(service.create({ buyerId, dailyOfferId: offerId })),
      ).toBe('BUYER_BANNED');
    });

    it('a closed offer cannot be reserved → OFFER_UNAVAILABLE', async () => {
      const { offerId } = await seedVenueWithOffer({
        total: 5,
        remaining: 5,
        status: 'CLOSED',
      });
      const buyerId = await seedBuyer();

      expect(
        await reason(service.create({ buyerId, dailyOfferId: offerId })),
      ).toBe('OFFER_UNAVAILABLE');
    });

    it('concurrent reserves by ONE buyer never exceed the daily limit (serialized)', async () => {
      const { offerId } = await seedVenueWithOffer({
        total: 10,
        remaining: 10,
      });
      const buyerId = await seedBuyer();

      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () =>
          service.create({ buyerId, dailyOfferId: offerId }),
        ),
      );
      const ok = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(ok).toHaveLength(2);
      expect(rejected).toHaveLength(3);
      for (const r of rejected) {
        expect((r as PromiseRejectedResult).reason?.reason).toBe(
          'DAILY_LIMIT_REACHED',
        );
      }
    });

    it('concurrent reserves by many buyers on a 1-bag offer → exactly one wins', async () => {
      const { offerId } = await seedVenueWithOffer({ total: 1, remaining: 1 });
      const buyerIds = await Promise.all(
        Array.from({ length: 6 }, () => seedBuyer()),
      );

      const results = await Promise.allSettled(
        buyerIds.map((buyerId) =>
          service.create({ buyerId, dailyOfferId: offerId }),
        ),
      );
      const ok = results.filter((r) => r.status === 'fulfilled');
      expect(ok).toHaveLength(1);

      const [offer] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.id, offerId));
      expect(offer?.bagCountRemaining).toBe(0);
    });

    // ---- auto-close cron --------------------------------------------------

    async function seedReservedWindow(windowEndUtc: Date): Promise<{
      venueId: string;
      reservationId: string;
    }> {
      const venue = first(
        await db
          .insert(venues)
          .values({
            chainId: await newChainId(),
            name: 'AutoClose Test',
            type: 'BAKERY',
            address: 'Testna 4',
            lat: 44.8,
            lng: 20.4,
            pib: `74${String(phoneSeq).padStart(6, '0')}`,
          })
          .returning(),
        'venue',
      );
      const offer = first(
        await db
          .insert(dailyOffers)
          .values({
            category: 'STANDARD',
            venueId: venue.id,
            date: '2026-06-15',
            bagCountTotal: 2,
            bagCountRemaining: 1,
            price: 400,
            windowStartUtc: new Date(windowEndUtc.getTime() - 60 * 60 * 1000),
            windowEndUtc,
          })
          .returning(),
        'offer',
      );
      const buyerId = await seedBuyer();
      const reservation = first(
        await db
          .insert(reservations)
          .values({
            dailyOfferId: offer.id,
            venueId: venue.id,
            buyerId,
            date: '2026-06-15',
            code: '9090',
          })
          .returning(),
        'reservation',
      );
      return { venueId: venue.id, reservationId: reservation.id };
    }

    it('auto-closes a RESERVED reservation past windowEnd+60min → AUTO_CLOSED, bills once', async () => {
      const windowEnd = new Date('2026-06-15T18:30:00Z');
      const { venueId, reservationId } = await seedReservedWindow(windowEnd);
      const now = new Date('2026-06-15T20:00:00Z'); // > windowEnd + 60min

      const result = await service.autoCloseDue(now);
      expect(result.closed).toBe(1);

      const [res] = await db
        .select()
        .from(reservations)
        .where(eq(reservations.id, reservationId));
      expect(res?.status).toBe('AUTO_CLOSED');

      const bills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservationId));
      expect(bills).toHaveLength(1);

      const [venue] = await db
        .select()
        .from(venues)
        .where(eq(venues.id, venueId));
      expect(venue?.collectedBagsTotal).toBe(1);
    });

    it('is idempotent: a second auto-close run does not bill again', async () => {
      const windowEnd = new Date('2026-06-15T18:30:00Z');
      const { reservationId } = await seedReservedWindow(windowEnd);
      const now = new Date('2026-06-15T20:00:00Z');

      expect((await service.autoCloseDue(now)).closed).toBe(1);
      expect((await service.autoCloseDue(now)).closed).toBe(0);

      const bills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservationId));
      expect(bills).toHaveLength(1);
    });

    it('leaves a reservation still inside its no-show grace window untouched', async () => {
      const windowEnd = new Date('2026-06-15T18:30:00Z');
      const { reservationId } = await seedReservedWindow(windowEnd);
      const now = new Date('2026-06-15T19:00:00Z'); // only 30min past windowEnd

      expect((await service.autoCloseDue(now)).closed).toBe(0);

      const [res] = await db
        .select()
        .from(reservations)
        .where(eq(reservations.id, reservationId));
      expect(res?.status).toBe('RESERVED');
    });

    // ---- dispute resolved for the buyer → DISPUTE_CORRECTION ----------

    it('buyer wins a no-show dispute → COLLECTED, billed as DISPUTE_CORRECTION (not BAG_FEE)', async () => {
      const { reservationId } = await seedReserved(); // window ends 18:30Z

      // Drive through the state machine (never set status directly):
      await service.apply(
        reservationId,
        { type: 'VENUE_NO_SHOW' },
        new Date('2026-06-15T19:00:00Z'), // within windowEnd + 60min
      );
      const resolved = await service.apply(
        reservationId,
        {
          type: 'DISPUTE_RESOLVE_BUYER',
          disputeOpenedAt: new Date('2026-06-15T20:00:00Z'),
        },
        new Date('2026-06-15T20:05:00Z'),
      );
      expect(resolved.status).toBe('COLLECTED');

      const bills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservationId));
      expect(bills).toHaveLength(1);
      expect(bills[0]?.type).toBe('DISPUTE_CORRECTION');
      expect(bills[0]?.amount).toBe(80);
    });

    it('re-resolving the same dispute does not bill twice (idempotent)', async () => {
      const { reservationId } = await seedReserved();
      await service.apply(
        reservationId,
        { type: 'VENUE_NO_SHOW' },
        new Date('2026-06-15T19:00:00Z'),
      );
      const event = {
        type: 'DISPUTE_RESOLVE_BUYER' as const,
        disputeOpenedAt: new Date('2026-06-15T20:00:00Z'),
      };
      await service.apply(
        reservationId,
        event,
        new Date('2026-06-15T20:05:00Z'),
      );
      await service.apply(
        reservationId,
        event,
        new Date('2026-06-15T20:10:00Z'),
      );

      const bills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservationId));
      expect(bills).toHaveLength(1);
    });

    it('the DB backstop rejects a second fee-bearing item for one reservation', async () => {
      const { venueId, reservationId } = await seedReserved();
      await db.insert(billingItems).values({
        venueId,
        reservationId,
        type: 'BAG_FEE',
        amount: 80,
        period: '2026-06',
      });

      await expect(
        db.insert(billingItems).values({
          venueId,
          reservationId,
          type: 'DISPUTE_CORRECTION',
          amount: 80,
          period: '2026-06',
        }),
      ).rejects.toThrow();
    });

    // ---- trial silences fees; reversal requires a booked correction -

    it('collect on a venue in trial → COLLECTED, no BAG_FEE row (control: past trial bills)', async () => {
      // Venue in trial at collect time (2026-06-15) → the money row is skipped.
      const inTrial = await seedReserved(new Date('2027-01-01T00:00:00Z'));
      const result = await service.apply(
        inTrial.reservationId,
        { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
        new Date('2026-06-15T18:00:00Z'),
      );
      expect(result.status).toBe('COLLECTED');
      const trialBills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, inTrial.reservationId));
      expect(trialBills).toHaveLength(0);
      // The transition itself is still recorded on the event log.
      const events = await db
        .select()
        .from(reservationEvents)
        .where(eq(reservationEvents.reservationId, inTrial.reservationId));
      expect(events.length).toBeGreaterThanOrEqual(1);

      // Control: same flow with the trial already expired → BAG_FEE booked.
      const expired = await seedReserved(new Date('2026-06-01T00:00:00Z'));
      await service.apply(
        expired.reservationId,
        { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
        new Date('2026-06-15T18:00:00Z'),
      );
      const billedBills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, expired.reservationId));
      expect(billedBills).toHaveLength(1);
      expect(billedBills[0]?.type).toBe('BAG_FEE');
    });

    it('dispute won during trial → no DISPUTE_CORRECTION; override back to venue → no REVERSAL', async () => {
      const { reservationId } = await seedReserved(
        new Date('2027-01-01T00:00:00Z'),
      );
      await service.apply(
        reservationId,
        { type: 'VENUE_NO_SHOW' },
        new Date('2026-06-15T19:00:00Z'),
      );
      const resolved = await service.apply(
        reservationId,
        {
          type: 'DISPUTE_RESOLVE_BUYER',
          disputeOpenedAt: new Date('2026-06-15T20:00:00Z'),
        },
        new Date('2026-06-15T20:05:00Z'),
      );
      expect(resolved.status).toBe('COLLECTED');
      const afterWin = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservationId));
      expect(afterWin).toHaveLength(0); // trial silences the correction

      // Override back to the venue: no correction was ever booked, so a
      // reversal would hand the venue free money — it must be skipped too.
      const overridden = await service.apply(
        reservationId,
        { type: 'DISPUTE_OVERRIDE_VENUE' },
        new Date('2026-06-16T10:00:00Z'),
      );
      expect(overridden.status).toBe('NO_SHOW');
      const afterOverride = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservationId));
      expect(afterOverride).toHaveLength(0);
    });

    it('trial is keyed to the BAG day — a slow resolution after trial end books no correction (control: bag after trial bills)', async () => {
      // Bag window 2026-06-15 17:30Z (inside trial), trial ends 2026-06-16,
      // the dispute is resolved on 2026-06-17 — AFTER the trial. The honest
      // path (venue confirms pickup on the 15th) would have been free, so the
      // paperwork date must not turn it into a paid bag.
      const { reservationId } = await seedReserved(
        new Date('2026-06-16T00:00:00Z'),
      );
      await service.apply(
        reservationId,
        { type: 'VENUE_NO_SHOW' },
        new Date('2026-06-15T19:00:00Z'),
      );
      const resolved = await service.apply(
        reservationId,
        {
          type: 'DISPUTE_RESOLVE_BUYER',
          disputeOpenedAt: new Date('2026-06-15T20:00:00Z'),
        },
        new Date('2026-06-17T10:00:00Z'),
      );
      expect(resolved.status).toBe('COLLECTED');
      const bills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservationId));
      expect(bills).toHaveLength(0);

      // Control: trial ended BEFORE the bag day → the correction is booked
      // even though the resolution instant is the same.
      const control = await seedReserved(new Date('2026-06-15T00:00:00Z'));
      await service.apply(
        control.reservationId,
        { type: 'VENUE_NO_SHOW' },
        new Date('2026-06-15T19:00:00Z'),
      );
      await service.apply(
        control.reservationId,
        {
          type: 'DISPUTE_RESOLVE_BUYER',
          disputeOpenedAt: new Date('2026-06-15T20:00:00Z'),
        },
        new Date('2026-06-17T10:00:00Z'),
      );
      const controlBills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, control.reservationId));
      expect(controlBills.map((item) => item.type)).toEqual([
        'DISPUTE_CORRECTION',
      ]);
    });

    it('non-trial override after a booked correction still books exactly one reversal', async () => {
      const { reservationId } = await seedReserved(
        new Date('2026-06-01T00:00:00Z'), // trial long over — normal path
      );
      await service.apply(
        reservationId,
        { type: 'VENUE_NO_SHOW' },
        new Date('2026-06-15T19:00:00Z'),
      );
      await service.apply(
        reservationId,
        {
          type: 'DISPUTE_RESOLVE_BUYER',
          disputeOpenedAt: new Date('2026-06-15T20:00:00Z'),
        },
        new Date('2026-06-15T20:05:00Z'),
      );
      await service.apply(
        reservationId,
        { type: 'DISPUTE_OVERRIDE_VENUE' },
        new Date('2026-06-16T10:00:00Z'),
      );
      const bills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservationId));
      expect(bills.map((item) => item.type).sort()).toEqual([
        'DISPUTE_CORRECTION',
        'DISPUTE_CORRECTION_REVERSAL',
      ]);
      expect(bills.reduce((sum, item) => sum + item.amount, 0)).toBe(0);
    });

    // ---- concurrent apply on one reservation (FOR UPDATE) -------------

    it('concurrent collects on one reservation: bills once and none reject', async () => {
      const { venueId, reservationId } = await seedReserved();

      const within = new Date('2026-06-15T18:00:00Z');
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () =>
          service.apply(
            reservationId,
            { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
            within,
          ),
        ),
      );
      // The row lock serializes the overlapping txns: the first collects, the
      // rest re-read COLLECTED and no-op. Without it they'd race past the read
      // and the losers would hit the unique index → rejected.
      expect(results.every((r) => r.status === 'fulfilled')).toBe(true);

      const bills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservationId));
      expect(bills).toHaveLength(1);

      const [venue] = await db
        .select()
        .from(venues)
        .where(eq(venues.id, venueId));
      expect(venue?.collectedBagsTotal).toBe(1);
    });

    // ---- billing reconciliation (CLAUDE.md) --------------------------

    it("a venue's monthly billing total recomputes from reservation outcomes", async () => {
      const { venueId, offerId } = await seedVenueWithOffer({
        total: 4,
        remaining: 4,
      });
      const reserve = async (): Promise<string> => {
        const buyerId = await seedBuyer();
        const r = await service.create({ buyerId, dailyOfferId: offerId });
        return r.id;
      };
      const [collected1, collected2, autoClosed, disputed] = await Promise.all([
        reserve(),
        reserve(),
        reserve(),
        reserve(),
      ]);
      // The fixture window is RELATIVE (now−1h … now+2h) since the S8 reserve
      // guard — derive every instant from it instead of fixed calendar dates.
      const within = new Date(); // inside the window
      const afterDeadline = new Date(Date.now() + 4 * 60 * 60 * 1000); // > windowEnd + 60min

      // Two collected, one auto-closed, one no-show → dispute won by buyer.
      await service.apply(
        collected1,
        { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
        within,
      );
      await service.apply(
        collected2,
        { type: 'BUYER_SWIPE', at: within, lat: 44.8, lng: 20.4 },
        within,
      );
      await service.apply(autoClosed, { type: 'AUTO_CLOSE' }, afterDeadline);
      await service.apply(disputed, { type: 'VENUE_NO_SHOW' }, within);
      await service.apply(
        disputed,
        { type: 'DISPUTE_RESOLVE_BUYER', disputeOpenedAt: within },
        new Date(Date.now() + 60 * 60 * 1000),
      );

      // Recompute the expected total from the reservations' terminal states:
      // every COLLECTED or AUTO_CLOSED bag owes one 80 RSD fee.
      const rows = await db
        .select({ status: reservations.status })
        .from(reservations)
        .where(eq(reservations.venueId, venueId));
      const billable = rows.filter(
        (r) => r.status === 'COLLECTED' || r.status === 'AUTO_CLOSED',
      ).length;
      expect(billable).toBe(4);

      const bills = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.venueId, venueId));
      const total = bills.reduce((sum, b) => sum + b.amount, 0);
      expect(bills).toHaveLength(billable);
      expect(total).toBe(billable * 80);
    });
  },
);
