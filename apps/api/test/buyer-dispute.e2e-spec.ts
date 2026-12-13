import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  billingItems,
  buyers,
  chains,
  dailyOffers,
  disputes,
  reservations,
  strikes,
  users,
  venues,
} from '@so/db/schema';
import { buyerValues } from './fixtures';
import argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import { MockStorageProvider } from './../src/infra/storage/providers/mock-storage.provider';
import { STORAGE_PROVIDER } from './../src/infra/storage/storage.types';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Buyer dispute: open (swipe auto-resolve / receipt) + presign (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;
    let tokens: TokenService;
    const storage = new MockStorageProvider(900);

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(STORAGE_PROVIDER)
        .useValue(storage)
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
      tokens = moduleRef.get(TokenService);
      app = moduleRef.createNestApplication<NestExpressApplication>({
        bufferLogs: true,
      });
      configureApp(app, validateEnv(process.env));
      await app.init();
    });
    afterAll(async () => app.close());
    beforeEach(async () => {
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
      ]);
    });

    let seq = 0;
    function belgradeToday(): string {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
    }
    function pngHeader(w: number, h: number): Buffer {
      const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const ihdr = Buffer.alloc(25);
      ihdr.writeUInt32BE(13, 0);
      ihdr.write('IHDR', 4, 'ascii');
      ihdr.writeUInt32BE(w, 8);
      ihdr.writeUInt32BE(h, 12);
      ihdr[16] = 8;
      ihdr[17] = 6;
      return Buffer.concat([sig, ihdr]);
    }
    async function seedBuyer() {
      const [b] = await db
        .insert(buyers)
        .values(
          buyerValues({ phone: `+38160${String(seq++).padStart(7, '0')}` }),
        )
        .returning();
      if (!b) throw new Error('buyer');
      return {
        id: b.id,
        token: tokens.signAccess({ sub: b.id, kind: 'BUYER' }),
      };
    }
    async function seedStaffToken() {
      const pib = `85${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'C', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [u] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `o${seq}@x.test`,
          passwordHash,
          name: 'O',
          role: 'CHAIN_OWNER',
        })
        .returning();
      if (!u) throw new Error('user');
      return tokens.signAccess({ sub: u.id, kind: 'USER' });
    }
    // venue at lat 44 / lng 20; window now-30min..now+30min (a fresh swipe now is
    // in-window); status from opts (default NO_SHOW); noShowMarkedAt = now -
    // (opts.noShowMarkedMsAgo ?? 5min); + a strike on NO_SHOW.
    async function seedReservation(
      buyerId: string,
      opts: {
        status?: 'NO_SHOW' | 'RESERVED';
        noShowMarkedMsAgo?: number;
      } = {},
    ) {
      const status = opts.status ?? 'NO_SHOW';
      const pib = `86${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'C', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
      const [venue] = await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'V',
          type: 'BAKERY',
          address: 'A',
          lat: 44,
          lng: 20,
          pib,
        })
        .returning();
      if (!venue) throw new Error('venue');
      const now = Date.now();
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
          windowStartUtc: new Date(now - 30 * 60_000),
          windowEndUtc: new Date(now + 30 * 60_000),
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
          code: String(1000 + (seq % 9000)).padStart(4, '0'),
          status,
          noShowMarkedAt:
            status === 'NO_SHOW'
              ? new Date(now - (opts.noShowMarkedMsAgo ?? 5 * 60_000))
              : null,
        })
        .returning();
      if (!r) throw new Error('reservation');
      if (status === 'NO_SHOW') {
        await db.insert(strikes).values({
          buyerId,
          reservationId: r.id,
          reason: 'NO_SHOW',
          expiresAt: new Date(now + 90 * 86400_000),
        });
      }
      return { reservation: r };
    }
    async function uploadKey(
      buyer: { token: string },
      bytes: Buffer,
      contentType = 'image/png',
    ) {
      const up = await request(app.getHttpServer())
        .post('/me/disputes/upload-url')
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ contentType, ext: 'png' });
      storage.put(up.body.key, bytes, contentType);
      return up.body.key as string;
    }

    it('S7a auto-resolve: swipe at venue in-window → COLLECTED, AUTO_RESOLVED_BUYER, strike removed, one DISPUTE_CORRECTION', async () => {
      const buyer = await seedBuyer();
      const { reservation } = await seedReservation(buyer.id);
      const res = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/dispute`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ swipe: { lat: 44, lng: 20 } });
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('AUTO_RESOLVED_BUYER');
      expect(res.body.reservationStatus).toBe('COLLECTED');
      const items = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservation.id));
      expect(items.filter((i) => i.type === 'DISPUTE_CORRECTION').length).toBe(
        1,
      );
      const liveStrikes = await db
        .select()
        .from(strikes)
        .where(
          and(
            eq(strikes.reservationId, reservation.id),
            isNull(strikes.deletedAt),
          ),
        );
      expect(liveStrikes.length).toBe(0);
    });

    it('swipe too far → no auto-resolve; receipt required (422), then OPEN with a verified receipt', async () => {
      const buyer = await seedBuyer();
      const { reservation } = await seedReservation(buyer.id);
      const far = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/dispute`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ swipe: { lat: 45.9, lng: 21.9 } });
      expect(far.status).toBe(422);
      expect(far.body.code).toBe('DISPUTE_RECEIPT_REQUIRED');
      const [stillNoShow] = await db
        .select({ status: reservations.status })
        .from(reservations)
        .where(eq(reservations.id, reservation.id));
      expect(stillNoShow?.status).toBe('NO_SHOW');
      const key = await uploadKey(buyer, pngHeader(300, 300));
      const open = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/dispute`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ receiptPhotoKey: key });
      expect(open.status).toBe(201);
      expect(open.body.status).toBe('OPEN');
      expect(open.body.reservationStatus).toBe('NO_SHOW');
    });

    it('photo path: missing receipt → 422; a non-image key → 422 + object deleted', async () => {
      const buyer = await seedBuyer();
      const { reservation } = await seedReservation(buyer.id);
      expect(
        (
          await request(app.getHttpServer())
            .post(`/reservations/${reservation.id}/dispute`)
            .set('authorization', `Bearer ${buyer.token}`)
            .send({})
        ).status,
      ).toBe(422);
      const key = await uploadKey(buyer, Buffer.from('not an image'));
      const bad = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/dispute`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ receiptPhotoKey: key });
      expect(bad.status).toBe(422);
      expect(await storage.head(key)).toBeNull();
    });

    it('a key under another buyer namespace or a foreign prefix → rejected, foreign object NOT deleted', async () => {
      const a = await seedBuyer();
      const { reservation } = await seedReservation(a.id);

      // (1) A real, valid object owned by buyer B — buyer A must not be able to
      // name it. The buyerId-bound guard refuses it (403) and, crucially, the
      // object is NOT deleted (never touch an object outside our namespace).
      const b = await seedBuyer();
      const bKey = `disputes/${b.id}/${'0'.repeat(8)}.png`;
      storage.put(bKey, pngHeader(300, 300), 'image/png');
      const crossOwner = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/dispute`)
        .set('authorization', `Bearer ${a.token}`)
        .send({ receiptPhotoKey: bKey });
      expect(crossOwner.status).toBe(403);
      expect(crossOwner.body.code).toBe('DISPUTE_KEY_NOT_OWNED');
      expect(await storage.head(bKey)).not.toBeNull();

      // (2) A foreign-prefix object (e.g. a venue logo). Same outcome: refused,
      // object untouched — proving the delete-primitive is closed.
      const foreignKey = 'venue-logos/secret.png';
      storage.put(foreignKey, pngHeader(300, 300), 'image/png');
      const foreign = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/dispute`)
        .set('authorization', `Bearer ${a.token}`)
        .send({ receiptPhotoKey: foreignKey });
      expect(foreign.status).toBe(403);
      expect(await storage.head(foreignKey)).not.toBeNull();
    });

    it('upload-url returns a buyer-namespaced key', async () => {
      const buyer = await seedBuyer();
      const up = await request(app.getHttpServer())
        .post('/me/disputes/upload-url')
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ contentType: 'image/png', ext: 'png' });
      expect(up.status).toBe(201);
      expect(up.body.key).toMatch(
        new RegExp(`^disputes/${buyer.id}/[0-9a-f-]{36}\\.png$`),
      );
    });

    it('deadline: dispute after noShowMarkedAt + 24h → 409', async () => {
      const buyer = await seedBuyer();
      const { reservation } = await seedReservation(buyer.id, {
        noShowMarkedMsAgo: 25 * 3600_000,
      });
      const key = await uploadKey(buyer, pngHeader(300, 300));
      const res = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/dispute`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ receiptPhotoKey: key });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DISPUTE_DEADLINE_PASSED');
    });

    it('one-per-reservation: a second OPEN (reservation still NO_SHOW) → 409 ALREADY_OPEN', async () => {
      // Use the photo path: it leaves the reservation NO_SHOW, so the second
      // attempt passes the state gate and genuinely hits the partial-unique
      // constraint (an auto-resolve would flip it COLLECTED → WRONG_STATE first).
      const buyer = await seedBuyer();
      const { reservation } = await seedReservation(buyer.id);
      const first = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/dispute`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ receiptPhotoKey: await uploadKey(buyer, pngHeader(300, 300)) });
      expect(first.status).toBe(201);
      expect(first.body.status).toBe('OPEN');
      const second = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/dispute`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ receiptPhotoKey: await uploadKey(buyer, pngHeader(300, 300)) });
      expect(second.status).toBe(409);
      expect(second.body.code).toBe('DISPUTE_ALREADY_OPEN');
    });

    it('IDOR: buyer A disputing buyer B reservation → 404; a non-NO_SHOW reservation → 409', async () => {
      const a = await seedBuyer();
      const b = await seedBuyer();
      const bRes = await seedReservation(b.id);
      expect(
        (
          await request(app.getHttpServer())
            .post(`/reservations/${bRes.reservation.id}/dispute`)
            .set('authorization', `Bearer ${a.token}`)
            .send({ swipe: { lat: 44, lng: 20 } })
        ).status,
      ).toBe(404);
      const aReserved = await seedReservation(a.id, { status: 'RESERVED' });
      expect(
        (
          await request(app.getHttpServer())
            .post(`/reservations/${aReserved.reservation.id}/dispute`)
            .set('authorization', `Bearer ${a.token}`)
            .send({ swipe: { lat: 44, lng: 20 } })
        ).status,
      ).toBe(409);
    });

    it('description is stored; response carries venue/code context + presigned photo URLs', async () => {
      const buyer = await seedBuyer();
      const { reservation } = await seedReservation(buyer.id);
      const key = await uploadKey(buyer, pngHeader(300, 300));
      const open = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/dispute`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({
          receiptPhotoKey: key,
          description: 'Kesa je bila skoro prazna.',
        });
      expect(open.status).toBe(201);
      expect(open.body.venueName).toBe('V');
      expect(open.body.reservationCode).toBe(reservation.code);
      expect(typeof open.body.receiptPhotoUrl).toBe('string');
      expect(open.body.bagPhotoUrl).toBeNull();
      // The buyer sees their OWN description echoed back on the status screen.
      expect(open.body.description).toBe('Kesa je bila skoro prazna.');
      const [row] = await db
        .select({ buyerDescription: disputes.buyerDescription })
        .from(disputes)
        .where(eq(disputes.reservationId, reservation.id));
      expect(row?.buyerDescription).toBe('Kesa je bila skoro prazna.');
    });

    it('GET /me/disputes: only the caller disputes, with context; 401/403 guarded', async () => {
      const a = await seedBuyer();
      const b = await seedBuyer();
      const aRes = await seedReservation(a.id);
      const bRes = await seedReservation(b.id);
      for (const [who, r] of [[a, aRes] as const, [b, bRes] as const]) {
        await request(app.getHttpServer())
          .post(`/reservations/${r.reservation.id}/dispute`)
          .set('authorization', `Bearer ${who.token}`)
          .send({ receiptPhotoKey: await uploadKey(who, pngHeader(300, 300)) });
      }
      const mine = await request(app.getHttpServer())
        .get('/me/disputes')
        .set('authorization', `Bearer ${a.token}`);
      expect(mine.status).toBe(200);
      expect(mine.body.length).toBe(1);
      expect(mine.body[0].reservationId).toBe(aRes.reservation.id);
      expect(mine.body[0].status).toBe('OPEN');
      expect(mine.body[0].venueName).toBe('V');
      expect('notes' in mine.body[0]).toBe(false);
      expect(
        (await request(app.getHttpServer()).get('/me/disputes')).status,
      ).toBe(401);
      const staff = await seedStaffToken();
      expect(
        (
          await request(app.getHttpServer())
            .get('/me/disputes')
            .set('authorization', `Bearer ${staff}`)
        ).status,
      ).toBe(403);
    });

    it('upload-url: 415 bad type; 401 unauthenticated; 403 STAFF token', async () => {
      const buyer = await seedBuyer();
      expect(
        (
          await request(app.getHttpServer())
            .post('/me/disputes/upload-url')
            .set('authorization', `Bearer ${buyer.token}`)
            .send({ contentType: 'application/zip', ext: 'zip' })
        ).status,
      ).toBe(415);
      expect(
        (
          await request(app.getHttpServer())
            .post('/me/disputes/upload-url')
            .send({ contentType: 'image/png', ext: 'png' })
        ).status,
      ).toBe(401);
      const staff = await seedStaffToken();
      expect(
        (
          await request(app.getHttpServer())
            .post('/me/disputes/upload-url')
            .set('authorization', `Bearer ${staff}`)
            .send({ contentType: 'image/png', ext: 'png' })
        ).status,
      ).toBe(403);
    });
  },
);
