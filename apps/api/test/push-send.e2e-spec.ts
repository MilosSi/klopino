import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  buyers,
  chains,
  dailyOffers,
  disputes,
  offerTemplateLines,
  offerTemplates,
  pushEvents,
  pushTokens,
  ratings,
  reservations,
  strikes,
  users,
  venueFollows,
  venues,
} from '@so/db/schema';
import { buyerValues } from './fixtures';
import argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { AdminDisputeService } from './../src/admin/admin-dispute.service';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import { OfferService } from './../src/offer/offer.service';
import { PushCron } from './../src/push/push.cron';
import { PushSenderService } from './../src/push/push-sender.service';
import { PUSH_PROVIDER } from './../src/push/push.types';
import { MockPushProvider } from './../src/push/providers/mock-push.provider';
import { ReservationService } from './../src/reservation/reservation.service';

describe.skipIf(!process.env.RUN_DB_TESTS)('Push sends (e2e, DB)', () => {
  let app: NestExpressApplication;
  let db: DbClient;
  let reservationSvc: ReservationService;
  let pushCron: PushCron;
  let sender: PushSenderService;
  let adminDisputes: AdminDisputeService;
  const provider = new MockPushProvider();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PUSH_PROVIDER)
      .useValue(provider)
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: async () => ({
          totalHits: 0,
          timeToExpire: 0,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .compile();
    db = moduleRef.get<DbClient>(DB_CLIENT);
    reservationSvc = moduleRef.get(ReservationService);
    pushCron = moduleRef.get(PushCron);
    sender = moduleRef.get(PushSenderService);
    adminDisputes = moduleRef.get(AdminDisputeService);
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bufferLogs: true,
    });
    configureApp(app, validateEnv(process.env));
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    provider.reset();
    await truncateTestTables(db, [
      'chains',
      'venues',
      'users',
      'buyers',
      'daily_offers',
      'reservations',
      'reservation_events',
      'billing_items',
      'strikes',
      'disputes',
      'push_tokens',
      'venue_follows',
      'push_events',
      'ratings',
    ]);
  });

  let seq = 0;
  function belgradeToday(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Belgrade',
    }).format(new Date());
  }
  async function seedBuyer(
    opts: {
      locale?: string;
      token?: string;
      status?: 'ACTIVE' | 'BANNED';
      banExpiresAt?: Date;
    } = {},
  ) {
    const [b] = await db
      .insert(buyers)
      .values({
        ...buyerValues({ phone: `+38160${String(seq++).padStart(7, '0')}` }),
        status: opts.status ?? 'ACTIVE',
        banExpiresAt: opts.banExpiresAt ?? null,
      })
      .returning();
    if (!b) throw new Error('buyer');
    if (opts.token) {
      await db.insert(pushTokens).values({
        buyerId: b.id,
        token: opts.token,
        platform: 'android',
        locale: opts.locale ?? 'sr',
      });
    }
    return b;
  }
  async function seedReservation(
    buyerId: string,
    opts: {
      status?: 'RESERVED' | 'NO_SHOW' | 'COLLECTED';
      windowEndInMs?: number;
    } = {},
  ) {
    const pib = `89${String(seq++).padStart(6, '0')}`;
    const [chain] = await db
      .insert(chains)
      .values({ name: 'C', pib, registrationNumber: pib })
      .returning();
    if (!chain) throw new Error('chain');
    const [venue] = await db
      .insert(venues)
      .values({
        chainId: chain.id,
        name: 'Pekara Ogled',
        type: 'BAKERY',
        address: 'A',
        lat: 44,
        lng: 20,
        pib,
        status: 'ACTIVE',
      })
      .returning();
    if (!venue) throw new Error('venue');
    const now = Date.now();
    const windowEnd = new Date(now + (opts.windowEndInMs ?? 20 * 60_000));
    const [offer] = await db
      .insert(dailyOffers)
      .values({
        category: 'STANDARD',
        venueId: venue.id,
        date: belgradeToday(),
        bagCountTotal: 5,
        bagCountRemaining: 4,
        price: 400,
        status: 'PUBLISHED',
        windowStartUtc: new Date(now - 40 * 60_000),
        windowEndUtc: windowEnd,
      })
      .returning();
    if (!offer) throw new Error('offer');
    const [r] = await db
      .insert(reservations)
      .values({
        dailyOfferId: offer.id,
        venueId: venue.id,
        buyerId,
        date: belgradeToday(),
        code: '4471',
        status: opts.status ?? 'RESERVED',
        noShowMarkedAt: opts.status === 'NO_SHOW' ? new Date() : null,
      })
      .returning();
    if (!r) throw new Error('reservation');
    return { venue, offer, reservation: r };
  }

  it('WINDOW_REMINDER sweep: one localized send with the code; re-run is a no-op', async () => {
    const buyer = await seedBuyer({ token: 'ExponentPushToken[t1]' });
    await seedReservation(buyer.id, { windowEndInMs: 20 * 60_000 });
    // Outside the 30min horizon → not due yet.
    const far = await seedBuyer({ token: 'ExponentPushToken[t2]' });
    await seedReservation(far.id, { windowEndInMs: 3 * 3600_000 });

    const first = await pushCron.windowReminderSweep();
    expect(first.sent).toBe(1);
    expect(provider.sent.length).toBe(1);
    expect(provider.sent[0]?.to).toBe('ExponentPushToken[t1]');
    expect(provider.sent[0]?.body).toContain('4471');
    expect(provider.sent[0]?.body).toContain('Pekara Ogled');
    expect(provider.sent[0]?.data.kind).toBe('WINDOW_REMINDER');

    const second = await pushCron.windowReminderSweep();
    expect(second.sent).toBe(0);
    expect(provider.sent.length).toBe(1);
  });

  it('RATE_REMINDER sweep: a COLLECTED bag nudges once ~2h after the window; rated/fresh/expired skip', async () => {
    const buyer = await seedBuyer({ token: 'ExponentPushToken[r1]' });
    // Due: collected, window ended 2.5h ago, unrated.
    const due = await seedReservation(buyer.id, {
      status: 'COLLECTED',
      windowEndInMs: -150 * 60_000,
    });
    // Too fresh (1h ago) — the buyer may not have opened the bag yet.
    await seedReservation(buyer.id, {
      status: 'COLLECTED',
      windowEndInMs: -60 * 60_000,
    });
    // Rating window already over (49h) — never nudge for a closed window.
    await seedReservation(buyer.id, {
      status: 'COLLECTED',
      windowEndInMs: -49 * 3600_000,
    });
    // Already rated — nothing to nudge about.
    const rated = await seedReservation(buyer.id, {
      status: 'COLLECTED',
      windowEndInMs: -150 * 60_000,
    });
    await db.insert(ratings).values({
      reservationId: rated.reservation.id,
      buyerId: buyer.id,
      venueId: rated.venue.id,
      stars: 5,
    });
    // Not collected (RESERVED, ended long ago) — no rating, no nudge.
    await seedReservation(buyer.id, { windowEndInMs: -150 * 60_000 });

    const first = await pushCron.rateReminderSweep();
    expect(first.sent).toBe(1);
    expect(provider.sent.length).toBe(1);
    expect(provider.sent[0]?.data.kind).toBe('RATE_REMINDER');
    expect(provider.sent[0]?.data.subjectId).toBe(due.reservation.id);
    expect(provider.sent[0]?.body).toContain('Pekara Ogled');

    const second = await pushCron.rateReminderSweep();
    expect(second.sent).toBe(0);
    expect(provider.sent.length).toBe(1);
  });

  it('VENUE_NO_SHOW → NO_SHOW_QUESTION once; VENUE_CANCEL → VENUE_CANCELLED once', async () => {
    const buyer = await seedBuyer({ token: 'ExponentPushToken[t3]' });
    const a = await seedReservation(buyer.id);
    await reservationSvc.apply(a.reservation.id, { type: 'VENUE_NO_SHOW' });
    expect(provider.sent.length).toBe(1);
    expect(provider.sent[0]?.data.kind).toBe('NO_SHOW_QUESTION');
    expect(provider.sent[0]?.body).toContain('Pekara Ogled');

    const b = await seedReservation(buyer.id);
    await reservationSvc.apply(b.reservation.id, {
      type: 'VENUE_CANCEL',
      reason: 'VENUE_CLOSED',
    });
    // This cancel lands mid-window (past the buyer's cutoff) — O13 also mints
    // a priority token, so its PRIORITY_EARNED rides along with the cancel.
    expect(provider.sent.length).toBe(3);
    expect(provider.sent[1]?.data.kind).toBe('VENUE_CANCELLED');
    expect(provider.sent[2]?.data.kind).toBe('PRIORITY_EARNED');
  });

  it('publish fan-out: followers hear once, non-followers never', async () => {
    const follower = await seedBuyer({ token: 'ExponentPushToken[t4]' });
    const bystander = await seedBuyer({ token: 'ExponentPushToken[t5]' });
    const { venue, offer } = await seedReservation(follower.id);
    await db
      .insert(venueFollows)
      .values({ buyerId: follower.id, venueId: venue.id });
    void bystander;

    await sender.notifyFollowersOfPublish(
      { id: venue.id, name: venue.name },
      {
        id: offer.id,
        price: 400,
        windowStartUtc: offer.windowStartUtc,
        windowEndUtc: offer.windowEndUtc,
      },
    );
    await sender.notifyFollowersOfPublish(
      { id: venue.id, name: venue.name },
      {
        id: offer.id,
        price: 400,
        windowStartUtc: offer.windowStartUtc,
        windowEndUtc: offer.windowEndUtc,
      },
    );
    expect(provider.sent.length).toBe(1);
    expect(provider.sent[0]?.to).toBe('ExponentPushToken[t4]');
    expect(provider.sent[0]?.data.kind).toBe('OFFER_PUBLISHED');
    expect(provider.sent[0]?.body).toContain('400');
  });

  it('publish fan-out: a 2-line publish sends ONE push per follower, priced at the CHEAPEST line', async () => {
    const follower = await seedBuyer({ token: 'ExponentPushToken[f10]' });
    const pib = `89${String(seq++).padStart(6, '0')}`;
    const [chain] = await db
      .insert(chains)
      .values({ name: 'C', pib, registrationNumber: pib })
      .returning();
    if (!chain) throw new Error('chain');
    const [venue] = await db
      .insert(venues)
      .values({
        chainId: chain.id,
        name: 'Pekara Ogled',
        type: 'BAKERY',
        address: 'A',
        lat: 44,
        lng: 20,
        pib,
        status: 'ACTIVE',
      })
      .returning();
    if (!venue) throw new Error('venue');
    const [tpl] = await db
      .insert(offerTemplates)
      .values({
        venueId: venue.id,
        daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
        windowStartLocal: '19:30',
        windowEndLocal: '20:30',
      })
      .returning();
    if (!tpl) throw new Error('template');
    await db.insert(offerTemplateLines).values([
      { templateId: tpl.id, category: 'STANDARD', bagCount: 3, price: 400 },
      { templateId: tpl.id, category: 'GURMAN', bagCount: 1, price: 800 },
    ]);
    await db
      .insert(venueFollows)
      .values({ buyerId: follower.id, venueId: venue.id });

    const offers = app.get(OfferService);
    expect((await offers.publishForDate(belgradeToday())).created).toBe(2);

    // ONE OFFER_PUBLISHED per follower — never one per category row.
    expect(provider.sent.length).toBe(1);
    expect(provider.sent[0]?.data.kind).toBe('OFFER_PUBLISHED');
    // Payload price = the CHEAPEST inserted offer (O13 stance: never advertise
    // a pricier bag than the entry price).
    expect(provider.sent[0]?.body).toContain('400');
    expect(provider.sent[0]?.body).not.toContain('800');
    const ledger = await db
      .select()
      .from(pushEvents)
      .where(eq(pushEvents.buyerId, follower.id));
    expect(ledger).toHaveLength(1);
  });

  it('BAN_LIFTED sweep: expired ban notifies once, in the device locale (ru)', async () => {
    const banned = await seedBuyer({
      token: 'ExponentPushToken[t6]',
      locale: 'ru',
      status: 'BANNED',
      banExpiresAt: new Date(Date.now() - 60_000),
    });
    const { reservation } = await seedReservation(banned.id, {
      status: 'NO_SHOW',
    });
    await db.insert(strikes).values({
      buyerId: banned.id,
      reservationId: reservation.id,
      reason: 'NO_SHOW',
      expiresAt: new Date(Date.now() + 90 * 86_400_000),
    });
    const first = await pushCron.banLiftedSweep();
    expect(first.sent).toBe(1);
    expect(provider.sent[0]?.title).toBe('С возвращением');
    const second = await pushCron.banLiftedSweep();
    expect(second.sent).toBe(0);
  });

  it('dead token is reaped after a send', async () => {
    const buyer = await seedBuyer({ token: 'ExponentPushToken[dead-1]' });
    const { reservation } = await seedReservation(buyer.id);
    await reservationSvc.apply(reservation.id, { type: 'VENUE_NO_SHOW' });
    const live = await db
      .select()
      .from(pushTokens)
      .where(
        and(eq(pushTokens.buyerId, buyer.id), isNull(pushTokens.deletedAt)),
      );
    expect(live.length).toBe(0);
  });

  it('inbox: sends land in GET /me/notifications (even with NO device), seen flips on POST; buyer-scoped', async () => {
    const tokens = app.get(TokenService);
    const withDevice = await seedBuyer({ token: 'ExponentPushToken[t8]' });
    const noDevice = await seedBuyer();
    const jwtA = tokens.signAccess({ sub: withDevice.id, kind: 'BUYER' });
    const jwtB = tokens.signAccess({ sub: noDevice.id, kind: 'BUYER' });

    const a = await seedReservation(withDevice.id);
    await reservationSvc.apply(a.reservation.id, { type: 'VENUE_NO_SHOW' });
    // No registered device: the push cannot deliver, but the inbox still records it.
    const b = await seedReservation(noDevice.id);
    await reservationSvc.apply(b.reservation.id, { type: 'VENUE_NO_SHOW' });

    const inboxA = await request(app.getHttpServer())
      .get('/me/notifications')
      .set('authorization', `Bearer ${jwtA}`);
    expect(inboxA.status).toBe(200);
    expect(inboxA.body.length).toBe(1);
    expect(inboxA.body[0].kind).toBe('NO_SHOW_QUESTION');
    expect(inboxA.body[0].title.length).toBeGreaterThan(0);
    expect(inboxA.body[0].subjectId).toBe(a.reservation.id);
    expect(inboxA.body[0].seen).toBe(false);

    const inboxB = await request(app.getHttpServer())
      .get('/me/notifications')
      .set('authorization', `Bearer ${jwtB}`);
    expect(inboxB.body.length).toBe(1);
    // Buyer-scoped: B never sees A's rows.
    expect(inboxB.body[0].subjectId).toBe(b.reservation.id);

    expect(
      (
        await request(app.getHttpServer())
          .post('/me/notifications/seen')
          .set('authorization', `Bearer ${jwtA}`)
      ).status,
    ).toBe(204);
    const after = await request(app.getHttpServer())
      .get('/me/notifications')
      .set('authorization', `Bearer ${jwtA}`);
    expect(after.body[0].seen).toBe(true);
  });

  it('inbox: clear-all soft-hides rows but dedup still blocks a resend; 14-day retention window', async () => {
    const tokens = app.get(TokenService);
    const buyer = await seedBuyer({ token: 'ExponentPushToken[t9]' });
    const jwt = tokens.signAccess({ sub: buyer.id, kind: 'BUYER' });
    const { reservation } = await seedReservation(buyer.id);
    await reservationSvc.apply(reservation.id, { type: 'VENUE_NO_SHOW' });

    // An old row (15 days) falls outside the retention window.
    await db.insert(pushEvents).values({
      buyerId: buyer.id,
      kind: 'BAN_LIFTED',
      subjectId: reservation.id,
      title: 'staro',
      body: 'staro',
      createdAt: new Date(Date.now() - 15 * 86_400_000),
    });

    const before = await request(app.getHttpServer())
      .get('/me/notifications')
      .set('authorization', `Bearer ${jwt}`);
    expect(before.body.length).toBe(1);
    expect(before.body[0].kind).toBe('NO_SHOW_QUESTION');

    expect(
      (
        await request(app.getHttpServer())
          .post('/me/notifications/clear')
          .set('authorization', `Bearer ${jwt}`)
      ).status,
    ).toBe(204);
    const after = await request(app.getHttpServer())
      .get('/me/notifications')
      .set('authorization', `Bearer ${jwt}`);
    expect(after.body.length).toBe(0);

    // The ledger survives the clear: re-delivering the same event stays a no-op.
    provider.reset();
    await reservationSvc.apply(reservation.id, { type: 'VENUE_NO_SHOW' });
    expect(provider.sent.length).toBe(0);
  });

  it('admin resolution → DISPUTE_RESOLVED with the #SP ref', async () => {
    const buyer = await seedBuyer({ token: 'ExponentPushToken[t7]' });
    const { reservation } = await seedReservation(buyer.id, {
      status: 'NO_SHOW',
    });
    const [dispute] = await db
      .insert(disputes)
      .values({
        reservationId: reservation.id,
        status: 'OPEN',
        openedAt: new Date(),
      })
      .returning();
    if (!dispute) throw new Error('dispute');
    const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
    const [admin] = await db
      .insert(users)
      .values({
        chainId: null,
        email: `admin${seq++}@x.test`,
        passwordHash,
        name: 'A',
        role: 'ADMIN',
      })
      .returning();
    if (!admin) throw new Error('admin');

    await adminDisputes.resolveVenue(admin.id, dispute.id, {});
    expect(provider.sent.length).toBe(1);
    expect(provider.sent[0]?.data.kind).toBe('DISPUTE_RESOLVED');
    expect(provider.sent[0]?.body).toContain(
      `#SP-${dispute.id.slice(-4).toUpperCase()}`,
    );
  });
});
