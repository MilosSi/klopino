import { Test } from '@nestjs/testing';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  buyers,
  chains,
  dailyOffers,
  offerTemplateLines,
  offerTemplates,
  reservations,
  users,
  venues,
} from '@so/db/schema';
import { buyerValues } from './fixtures';
import { isoWeekday } from '@so/domain';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { AppModule } from './../src/app.module';
import { DB_CLIENT } from './../src/db/db.module';
import { OfferService } from './../src/offer/offer.service';

function first<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (!row) throw new Error(`expected a ${what}`);
  return row;
}

let pibSeq = 0;
const nextPib = (): string => `73${String(pibSeq++).padStart(6, '0')}`;

// A Wednesday in summer (CEST +2) — the exact weekday is derived, so the test
// is date-agnostic; the date only fixes the DST offset we assert on.
const DATE = '2026-07-15';

// Needs Postgres + migrations: runs under `pnpm test:db` (RUN_DB_TESTS=1, the CI db job).
describe.skipIf(!process.env.RUN_DB_TESTS)('OfferService (e2e, DB)', () => {
  let db: DbClient;
  let service: OfferService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    db = moduleRef.get<DbClient>(DB_CLIENT);
    service = moduleRef.get(OfferService);
  });

  beforeEach(async () => {
    await truncateTestTables(db, [
      'chains',
      'venues',
      'users',
      'offer_templates',
      'daily_offers',
      'reservations',
      'buyers',
    ]);
  });

  async function seedVenue(opts?: {
    chain?: {
      trialDays?: number;
      trialStartMode?: 'FIRST_PUBLISH' | 'ACTIVATION';
      trialUntil?: Date;
    };
    trialEndsAt?: Date;
    trialStartedAt?: Date;
  }): Promise<{ venueId: string; userId: string; chainId: string }> {
    const chain = first(
      await db
        .insert(chains)
        .values({
          name: 'Offer Chain',
          pib: nextPib(),
          registrationNumber: nextPib(),
          ...(opts?.chain ?? {}),
        })
        .returning(),
      'chain',
    );
    const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
    const owner = first(
      await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `offer-owner-${pibSeq}@x.test`,
          passwordHash,
          name: 'O',
          role: 'CHAIN_OWNER',
        })
        .returning(),
      'owner',
    );
    const venue = first(
      await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'Offer Test',
          type: 'BAKERY',
          address: 'Testna 3',
          lat: 44.8,
          lng: 20.4,
          pib: nextPib(),
          ...(opts?.trialEndsAt !== undefined
            ? { trialEndsAt: opts.trialEndsAt }
            : {}),
          ...(opts?.trialStartedAt !== undefined
            ? { trialStartedAt: opts.trialStartedAt }
            : {}),
        })
        .returning(),
      'venue',
    );
    return { venueId: venue.id, userId: owner.id, chainId: chain.id };
  }

  async function venueTrialEnd(venueId: string): Promise<Date | null> {
    const [row] = await db
      .select({ trialEndsAt: venues.trialEndsAt })
      .from(venues)
      .where(eq(venues.id, venueId));
    if (!row) throw new Error('expected a venue');
    return row.trialEndsAt;
  }

  async function venueTrialStarted(venueId: string): Promise<Date | null> {
    const [row] = await db
      .select({ trialStartedAt: venues.trialStartedAt })
      .from(venues)
      .where(eq(venues.id, venueId));
    if (!row) throw new Error('expected a venue');
    return row.trialStartedAt;
  }

  async function seedTemplate(opts: {
    venueId: string;
    daysOfWeek: number[];
    active?: boolean;
    publishTimeLocal?: string;
    publishMode?: 'AUTO' | 'MANUAL';
    lines?: Array<{
      category: 'STANDARD' | 'PREMIUM' | 'GURMAN';
      bagCount: number;
      price: number;
    }>;
  }): Promise<string> {
    const tpl = first(
      await db
        .insert(offerTemplates)
        .values({
          venueId: opts.venueId,
          daysOfWeek: opts.daysOfWeek,
          windowStartLocal: '19:30',
          windowEndLocal: '20:30',
          active: opts.active ?? true,
          ...(opts.publishTimeLocal !== undefined
            ? { publishTimeLocal: opts.publishTimeLocal }
            : {}),
          ...(opts.publishMode !== undefined
            ? { publishMode: opts.publishMode }
            : {}),
        })
        .returning(),
      'template',
    );
    // A template sells only through its lines — every seed carries some.
    const lines = opts.lines ?? [
      { category: 'STANDARD' as const, bagCount: 5, price: 400 },
    ];
    await db
      .insert(offerTemplateLines)
      .values(lines.map((line) => ({ templateId: tpl.id, ...line })));
    return tpl.id;
  }

  it('publishes a PUBLISHED offer with full inventory and a DST-correct window', async () => {
    const { venueId } = await seedVenue();
    await seedTemplate({ venueId, daysOfWeek: [isoWeekday(DATE)] });

    const result = await service.publishForDate(DATE);
    expect(result.created).toBe(1);

    const [offer] = await db
      .select()
      .from(dailyOffers)
      .where(eq(dailyOffers.venueId, venueId));
    expect(offer?.status).toBe('PUBLISHED');
    expect(offer?.bagCountTotal).toBe(5);
    expect(offer?.bagCountRemaining).toBe(5);
    expect(offer?.price).toBe(400);
    expect(offer?.windowStartUtc.toISOString()).toBe(
      '2026-07-15T17:30:00.000Z',
    );
    expect(offer?.windowEndUtc.toISOString()).toBe('2026-07-15T18:30:00.000Z');
  });

  it('is idempotent: a second run creates no duplicate offers', async () => {
    const { venueId } = await seedVenue();
    await seedTemplate({ venueId, daysOfWeek: [isoWeekday(DATE)] });

    expect((await service.publishForDate(DATE)).created).toBe(1);
    expect((await service.publishForDate(DATE)).created).toBe(0);

    const offers = await db
      .select()
      .from(dailyOffers)
      .where(eq(dailyOffers.venueId, venueId));
    expect(offers).toHaveLength(1);
  });

  it('a 2-line template publishes one offer PER LINE (shared window); rerun inserts nothing', async () => {
    const { venueId } = await seedVenue();
    const templateId = await seedTemplate({
      venueId,
      daysOfWeek: [isoWeekday(DATE)],
      lines: [
        { category: 'STANDARD', bagCount: 3, price: 400 },
        { category: 'GURMAN', bagCount: 1, price: 800 },
      ],
    });

    expect((await service.publishForDate(DATE)).created).toBe(2);

    const offers = await db
      .select()
      .from(dailyOffers)
      .where(eq(dailyOffers.venueId, venueId));
    expect(offers).toHaveLength(2);
    const standard = offers.find((o) => o.category === 'STANDARD');
    const gurman = offers.find((o) => o.category === 'GURMAN');
    expect(standard).toMatchObject({
      bagCountTotal: 3,
      bagCountRemaining: 3,
      price: 400,
      status: 'PUBLISHED',
      templateId,
    });
    expect(gurman).toMatchObject({
      bagCountTotal: 1,
      bagCountRemaining: 1,
      price: 800,
      status: 'PUBLISHED',
      templateId,
    });
    // The window comes from the single template head — every category of a
    // venue shares one pickup window (the buyer comes once, staff packs once).
    for (const offer of offers) {
      expect(offer.windowStartUtc.toISOString()).toBe(
        '2026-07-15T17:30:00.000Z',
      );
      expect(offer.windowEndUtc.toISOString()).toBe('2026-07-15T18:30:00.000Z');
    }

    // Idempotent rerun via the (venue, date, category) unique: 0 new rows.
    expect((await service.publishForDate(DATE)).created).toBe(0);
    expect(
      await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.venueId, venueId)),
    ).toHaveLength(2);
  });

  it('skips templates not scheduled for that weekday', async () => {
    const { venueId } = await seedVenue();
    const otherDay = (isoWeekday(DATE) % 7) + 1;
    await seedTemplate({ venueId, daysOfWeek: [otherDay] });

    expect((await service.publishForDate(DATE)).created).toBe(0);
  });

  it('skips a venue whose owner paused publishing, and a deactivated one', async () => {
    const paused = await seedVenue();
    await seedTemplate({
      venueId: paused.venueId,
      daysOfWeek: [isoWeekday(DATE)],
    });
    await db
      .update(venues)
      .set({ publishingPaused: true })
      .where(eq(venues.id, paused.venueId));

    const deactivated = await seedVenue();
    await seedTemplate({
      venueId: deactivated.venueId,
      daysOfWeek: [isoWeekday(DATE)],
    });
    await db
      .update(venues)
      .set({ deactivated: true })
      .where(eq(venues.id, deactivated.venueId));

    expect((await service.publishForDate(DATE)).created).toBe(0);
  });

  it('skips inactive templates', async () => {
    const { venueId } = await seedVenue();
    await seedTemplate({
      venueId,
      daysOfWeek: [isoWeekday(DATE)],
      active: false,
    });

    expect((await service.publishForDate(DATE)).created).toBe(0);
  });

  it('the cron skips a MANUAL template on a scheduled weekday, but publishes once flipped to AUTO', async () => {
    const { venueId } = await seedVenue();
    const templateId = await seedTemplate({
      venueId,
      daysOfWeek: [isoWeekday(DATE)],
      publishMode: 'MANUAL',
    });

    // MANUAL: no daily offer even on a scheduled weekday at/after the hour.
    expect((await service.publishForDate(DATE)).created).toBe(0);
    expect(
      await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.venueId, venueId)),
    ).toHaveLength(0);

    // Flip the SAME template to AUTO → the cron now publishes it.
    await db
      .update(offerTemplates)
      .set({ publishMode: 'AUTO' })
      .where(eq(offerTemplates.id, templateId));
    expect((await service.publishForDate(DATE)).created).toBe(1);
  });

  it('manual publish (Objavi danas) SUCCEEDS for an active MANUAL template — mode never blocks the button', async () => {
    const { venueId, userId } = await seedVenue();
    await seedTemplate({
      venueId,
      daysOfWeek: [isoWeekday(DATE)],
      publishMode: 'MANUAL',
    });

    // Belgrade noon on DATE — before the 20:30 local window end.
    const now = new Date('2026-07-15T10:00:00Z');
    const offers = await service.publishTodayForVenue(venueId, userId, {}, now);
    expect(offers).toHaveLength(1);
    expect(offers[0]?.status).toBe('PUBLISHED');
    expect(offers[0]?.bagCountTotal).toBe(5);
    expect(offers[0]?.date).toBe(DATE);
  });

  it('”danas N”: raises the total, preserving reserved bags', async () => {
    const { venueId, userId } = await seedVenue();
    const offerId = first(
      await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId,
          date: DATE,
          bagCountTotal: 3,
          bagCountRemaining: 2,
          price: 400,
          windowStartUtc: new Date('2026-07-15T17:30:00Z'),
          windowEndUtc: new Date('2026-07-15T18:30:00Z'),
        })
        .returning(),
      'offer',
    ).id;
    // Reserved is counted from LIVE reservation rows (never counter deltas),
    // so the one taken bag exists as an actual reservation.
    const buyer = first(
      await db
        .insert(buyers)
        .values(buyerValues({ phone: '+381601119999' }))
        .returning(),
      'buyer',
    );
    await db.insert(reservations).values({
      dailyOfferId: offerId,
      venueId,
      buyerId: buyer.id,
      date: DATE,
      code: '6161',
      status: 'RESERVED',
    });

    const updated = await service.adjustDailyOffer(offerId, userId, {
      bagCountTotal: 5,
    });
    expect(updated.bagCountTotal).toBe(5);
    expect(updated.bagCountRemaining).toBe(4);
    expect(updated.status).toBe('PUBLISHED');
  });

  it('a venue inheriting the chain default publishes from it', async () => {
    const chain = first(
      await db
        .insert(chains)
        .values({
          name: 'Inherit Chain',
          pib: nextPib(),
          registrationNumber: nextPib(),
        })
        .returning(),
      'chain',
    );
    const venue = first(
      await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'Inherit Venue',
          type: 'BAKERY',
          address: 'A',
          lat: 44,
          lng: 20,
          pib: nextPib(),
          usesChainDefault: true,
        })
        .returning(),
      'venue',
    );
    const chainTpl = first(
      await db
        .insert(offerTemplates)
        .values({
          chainId: chain.id,
          daysOfWeek: [isoWeekday(DATE)],
          windowStartLocal: '19:30',
          windowEndLocal: '20:30',
        })
        .returning(),
      'chain template',
    );
    await db.insert(offerTemplateLines).values({
      templateId: chainTpl.id,
      category: 'STANDARD',
      bagCount: 7,
      price: 300,
    });

    expect((await service.publishForDate(DATE)).created).toBe(1);
    const [offer] = await db
      .select()
      .from(dailyOffers)
      .where(eq(dailyOffers.venueId, venue.id));
    expect(offer?.bagCountTotal).toBe(7); // from the chain default
    expect(offer?.templateId).toBe(chainTpl.id);
  });

  it('a venue with its own override publishes from the override, not the chain default', async () => {
    const chain = first(
      await db
        .insert(chains)
        .values({
          name: 'Override Chain',
          pib: nextPib(),
          registrationNumber: nextPib(),
        })
        .returning(),
      'chain',
    );
    const venue = first(
      await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'Override Venue',
          type: 'BAKERY',
          address: 'A',
          lat: 44,
          lng: 20,
          pib: nextPib(),
          usesChainDefault: false,
        })
        .returning(),
      'venue',
    );
    const chainTpl = first(
      await db
        .insert(offerTemplates)
        .values({
          chainId: chain.id,
          daysOfWeek: [isoWeekday(DATE)],
          windowStartLocal: '19:30',
          windowEndLocal: '20:30',
        })
        .returning(),
      'chain template',
    );
    const override = first(
      await db
        .insert(offerTemplates)
        .values({
          venueId: venue.id,
          daysOfWeek: [isoWeekday(DATE)],
          windowStartLocal: '18:00',
          windowEndLocal: '19:00',
        })
        .returning(),
      'override',
    );
    await db.insert(offerTemplateLines).values([
      {
        templateId: chainTpl.id,
        category: 'STANDARD',
        bagCount: 7,
        price: 300,
      },
      {
        templateId: override.id,
        category: 'STANDARD',
        bagCount: 2,
        price: 500,
      },
    ]);

    expect((await service.publishForDate(DATE)).created).toBe(1);
    const [offer] = await db
      .select()
      .from(dailyOffers)
      .where(eq(dailyOffers.venueId, venue.id));
    expect(offer?.bagCountTotal).toBe(2); // from the override
    expect(offer?.price).toBe(500);
    expect(offer?.templateId).toBe(override.id);
  });

  describe('hourly catch-up: publishForDate gated on the template publish hour', () => {
    it('does not publish before the template’s publish hour (Belgrade)', async () => {
      const { venueId } = await seedVenue();
      await seedTemplate({
        venueId,
        daysOfWeek: [isoWeekday(DATE)],
        publishTimeLocal: '14:00',
      });

      expect((await service.publishForDate(DATE, 9)).created).toBe(0);
    });

    it('publishes at the hour and catches up after it', async () => {
      const { venueId } = await seedVenue();
      await seedTemplate({
        venueId,
        daysOfWeek: [isoWeekday(DATE)],
        publishTimeLocal: '14:00',
      });
      expect((await service.publishForDate(DATE, 14)).created).toBe(1);

      const { venueId: venueId2 } = await seedVenue();
      await seedTemplate({
        venueId: venueId2,
        daysOfWeek: [isoWeekday(DATE)],
        publishTimeLocal: '14:00',
      });
      // First touched well after its hour — the catch-up gate (`<=`) still lets
      // it through instead of skipping the day because the cron missed 14:00.
      expect((await service.publishForDate(DATE, 18)).created).toBe(1);
    });

    it('a rerun after catch-up creates nothing', async () => {
      const { venueId } = await seedVenue();
      await seedTemplate({
        venueId,
        daysOfWeek: [isoWeekday(DATE)],
        publishTimeLocal: '14:00',
      });
      expect((await service.publishForDate(DATE, 18)).created).toBe(1);
      expect((await service.publishForDate(DATE, 18)).created).toBe(0);

      const offers = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.venueId, venueId));
      expect(offers).toHaveLength(1);
    });

    it('a venue override’s publish hour beats the chain default’s', async () => {
      const chain = first(
        await db
          .insert(chains)
          .values({
            name: 'Publish Hour Chain',
            pib: nextPib(),
            registrationNumber: nextPib(),
          })
          .returning(),
        'chain',
      );
      const venue = first(
        await db
          .insert(venues)
          .values({
            chainId: chain.id,
            name: 'Publish Hour Venue',
            type: 'BAKERY',
            address: 'A',
            lat: 44,
            lng: 20,
            pib: nextPib(),
            usesChainDefault: false,
          })
          .returning(),
        'venue',
      );
      const chainTpl = first(
        await db
          .insert(offerTemplates)
          .values({
            chainId: chain.id,
            daysOfWeek: [isoWeekday(DATE)],
            windowStartLocal: '19:30',
            windowEndLocal: '20:30',
            publishTimeLocal: '10:00',
          })
          .returning(),
        'chain template',
      );
      const override = first(
        await db
          .insert(offerTemplates)
          .values({
            venueId: venue.id,
            daysOfWeek: [isoWeekday(DATE)],
            windowStartLocal: '17:00',
            windowEndLocal: '18:00',
            publishTimeLocal: '15:00',
          })
          .returning(),
        'override',
      );
      await db.insert(offerTemplateLines).values([
        {
          templateId: chainTpl.id,
          category: 'STANDARD',
          bagCount: 7,
          price: 300,
        },
        {
          templateId: override.id,
          category: 'STANDARD',
          bagCount: 2,
          price: 500,
        },
      ]);

      expect((await service.publishForDate(DATE, 10)).created).toBe(0);
      expect((await service.publishForDate(DATE, 15)).created).toBe(1);
      const [offer] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.venueId, venue.id));
      expect(offer?.bagCountTotal).toBe(2); // from the override
    });
  });

  it('the „danas ništa" action: total 0 closes the offer', async () => {
    const { venueId, userId } = await seedVenue();
    const offerId = first(
      await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId,
          date: DATE,
          bagCountTotal: 3,
          bagCountRemaining: 2,
          price: 400,
          windowStartUtc: new Date('2026-07-15T17:30:00Z'),
          windowEndUtc: new Date('2026-07-15T18:30:00Z'),
        })
        .returning(),
      'offer',
    ).id;

    const updated = await service.adjustDailyOffer(offerId, userId, {
      bagCountTotal: 0,
    });
    expect(updated.bagCountTotal).toBe(0);
    expect(updated.bagCountRemaining).toBe(0);
    expect(updated.status).toBe('CLOSED');
  });

  describe('FIRST_PUBLISH trial trigger on the auto-publish path', () => {
    const DAY_MS = 86_400_000;
    // The template's second scheduled day, one day after DATE.
    const NEXT_DATE = '2026-07-16';

    it('first publish starts the trial at now + chain.trialDays; a second publish does not move it', async () => {
      const { venueId } = await seedVenue({ chain: { trialDays: 30 } });
      await seedTemplate({
        venueId,
        daysOfWeek: [isoWeekday(DATE), isoWeekday(NEXT_DATE)],
      });
      expect(await venueTrialEnd(venueId)).toBeNull();

      const before = Date.now();
      expect((await service.publishForDate(DATE)).created).toBe(1);
      const after = Date.now();

      const started = await venueTrialEnd(venueId);
      expect(started).not.toBeNull();
      // now + 30 days, within a minute of the call window.
      expect(started?.getTime()).toBeGreaterThanOrEqual(
        before + 30 * DAY_MS - 60_000,
      );
      expect(started?.getTime()).toBeLessThanOrEqual(
        after + 30 * DAY_MS + 60_000,
      );

      // The NEXT day's publish inserts again but must NOT restart the trial.
      expect((await service.publishForDate(NEXT_DATE)).created).toBe(1);
      expect((await venueTrialEnd(venueId))?.getTime()).toBe(
        started?.getTime(),
      );
    });

    it('a future negotiated trialUntil wins EXACTLY; a past one falls back to now + trialDays', async () => {
      const until = new Date(Date.now() + 90 * DAY_MS);
      const negotiated = await seedVenue({
        chain: { trialDays: 30, trialUntil: until },
      });
      const lapsed = await seedVenue({
        chain: {
          trialDays: 30,
          trialUntil: new Date('2026-01-01T00:00:00Z'), // past → inert
        },
      });
      for (const v of [negotiated, lapsed]) {
        await seedTemplate({
          venueId: v.venueId,
          daysOfWeek: [isoWeekday(DATE)],
        });
      }

      const before = Date.now();
      expect((await service.publishForDate(DATE)).created).toBe(2);
      const after = Date.now();

      expect((await venueTrialEnd(negotiated.venueId))?.getTime()).toBe(
        until.getTime(),
      );
      const fallback = await venueTrialEnd(lapsed.venueId);
      expect(fallback?.getTime()).toBeGreaterThanOrEqual(
        before + 30 * DAY_MS - 60_000,
      );
      expect(fallback?.getTime()).toBeLessThanOrEqual(
        after + 30 * DAY_MS + 60_000,
      );
    });

    it('an ACTIVATION-mode chain never has its venues touched by publish', async () => {
      const { venueId } = await seedVenue({
        chain: { trialStartMode: 'ACTIVATION' },
      });
      await seedTemplate({ venueId, daysOfWeek: [isoWeekday(DATE)] });

      expect((await service.publishForDate(DATE)).created).toBe(1);
      expect(await venueTrialEnd(venueId)).toBeNull();
    });

    it('set-if-null: a venue whose trial already started is never overwritten', async () => {
      const existing = new Date('2026-02-03T04:05:06Z');
      const { venueId } = await seedVenue({
        trialEndsAt: existing,
        trialStartedAt: existing,
      });
      await seedTemplate({ venueId, daysOfWeek: [isoWeekday(DATE)] });

      expect((await service.publishForDate(DATE)).created).toBe(1);
      expect((await venueTrialEnd(venueId))?.getTime()).toBe(
        existing.getTime(),
      );
    });

    // The trigger is defensive against a row that
    // carries trialEndsAt but is MISSING trialStartedAt — a legacy row that
    // slipped the migration 0038 backfill, or any direct-DB seed (Playwright
    // helpers included). That row's trial was already decided; the marker's
    // absence must never look like "untouched" and re-trigger it.
    it('legacy row (trialEndsAt set, trialStartedAt null) is never touched by first publish; trialStartedAt is NOT retro-stamped', async () => {
      const existing = new Date('2026-02-03T04:05:06Z');
      const { venueId } = await seedVenue({ trialEndsAt: existing });
      expect(await venueTrialStarted(venueId)).toBeNull();
      await seedTemplate({ venueId, daysOfWeek: [isoWeekday(DATE)] });

      expect((await service.publishForDate(DATE)).created).toBe(1);
      expect((await venueTrialEnd(venueId))?.getTime()).toBe(
        existing.getTime(),
      );
      expect(await venueTrialStarted(venueId)).toBeNull();
    });

    // A venue without a trial is billed from its
    // very first day — no exceptions. trialDays 0 resolves to trialEndsAt
    // NULL (never `now`), but trialStartedAt is still stamped so the
    // consumed trigger sticks even if the chain later adds a trial.
    it('no-trial chain: first publish sets trialEndsAt NULL + trialStartedAt; a later chain trial-config change does NOT retroactively start one', async () => {
      const { venueId, chainId } = await seedVenue({
        chain: { trialDays: 0 },
      });
      await seedTemplate({
        venueId,
        daysOfWeek: [isoWeekday(DATE), isoWeekday(NEXT_DATE)],
      });
      expect(await venueTrialEnd(venueId)).toBeNull();
      expect(await venueTrialStarted(venueId)).toBeNull();

      expect((await service.publishForDate(DATE)).created).toBe(1);
      expect(await venueTrialEnd(venueId)).toBeNull();
      expect(await venueTrialStarted(venueId)).not.toBeNull();

      // The chain later starts offering a trial to NEW starts — this venue's
      // trigger already fired (trialStartedAt is set), so it must NOT pick
      // one up on its next publish.
      await db
        .update(chains)
        .set({ trialDays: 30 })
        .where(eq(chains.id, chainId));
      expect((await service.publishForDate(NEXT_DATE)).created).toBe(1);
      expect(await venueTrialEnd(venueId)).toBeNull();
    });
  });
});
