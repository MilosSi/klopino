import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  buyers,
  chains,
  pushTokens,
  users,
  venueFollows,
  venues,
  offerTemplates,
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

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Push tokens + venue follows (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;
    let tokens: TokenService;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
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
        'push_tokens',
        'venue_follows',
        'push_events',
      ]);
    });

    let seq = 0;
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
      const pib = `87${String(seq++).padStart(6, '0')}`;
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
    async function seedVenue(name = 'V') {
      const pib = `88${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'C', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
      const [venue] = await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name,
          type: 'BAKERY',
          address: 'A',
          lat: 44,
          lng: 20,
          pib,
          status: 'ACTIVE',
        })
        .returning();
      if (!venue) throw new Error('venue');
      return venue;
    }

    it('register: upserts; same token re-registered by ANOTHER buyer moves it (shared device)', async () => {
      const a = await seedBuyer();
      const b = await seedBuyer();
      const expoToken = 'ExponentPushToken[shared-device]';
      const register = (who: { token: string }, locale = 'sr') =>
        request(app.getHttpServer())
          .post('/me/push-tokens')
          .set('authorization', `Bearer ${who.token}`)
          .send({ token: expoToken, platform: 'android', locale });
      expect((await register(a, 'ru')).status).toBe(201);
      expect((await register(a, 'ru')).status).toBe(201);
      let live = await db
        .select()
        .from(pushTokens)
        .where(
          and(eq(pushTokens.token, expoToken), isNull(pushTokens.deletedAt)),
        );
      expect(live.length).toBe(1);
      expect(live[0]?.buyerId).toBe(a.id);
      // The device language travels with the token — sends compose in it.
      expect(live[0]?.locale).toBe('ru');
      // Missing locale is a validation failure, not a silent 'sr'.
      expect(
        (
          await request(app.getHttpServer())
            .post('/me/push-tokens')
            .set('authorization', `Bearer ${a.token}`)
            .send({ token: expoToken, platform: 'android' })
        ).status,
      ).toBe(400);
      // Log out on the shared device, next buyer registers the same token.
      expect((await register(b)).status).toBe(201);
      live = await db
        .select()
        .from(pushTokens)
        .where(
          and(eq(pushTokens.token, expoToken), isNull(pushTokens.deletedAt)),
        );
      expect(live.length).toBe(1);
      expect(live[0]?.buyerId).toBe(b.id);
    });

    it('unregister: soft-deletes OWN token only; a foreign token is untouched (204 both ways)', async () => {
      const a = await seedBuyer();
      const b = await seedBuyer();
      await request(app.getHttpServer())
        .post('/me/push-tokens')
        .set('authorization', `Bearer ${a.token}`)
        .send({ token: 'ExponentPushToken[a]', platform: 'ios', locale: 'sr' });
      const unregister = (who: { token: string }, expoToken: string) =>
        request(app.getHttpServer())
          .post('/me/push-tokens/unregister')
          .set('authorization', `Bearer ${who.token}`)
          .send({ token: expoToken });
      // B naming A's token: no-op, never a probe (204, nothing revealed).
      expect((await unregister(b, 'ExponentPushToken[a]')).status).toBe(204);
      let live = await db
        .select()
        .from(pushTokens)
        .where(
          and(
            eq(pushTokens.token, 'ExponentPushToken[a]'),
            isNull(pushTokens.deletedAt),
          ),
        );
      expect(live.length).toBe(1);
      expect((await unregister(a, 'ExponentPushToken[a]')).status).toBe(204);
      live = await db
        .select()
        .from(pushTokens)
        .where(
          and(
            eq(pushTokens.token, 'ExponentPushToken[a]'),
            isNull(pushTokens.deletedAt),
          ),
        );
      expect(live.length).toBe(0);
    });

    it('follow lifecycle: PUT idempotent → GET lists venue context → DELETE unfollows → refollow works', async () => {
      const a = await seedBuyer();
      const venue = await seedVenue('Pekara Ogled');
      const follow = () =>
        request(app.getHttpServer())
          .put(`/me/follows/${venue.id}`)
          .set('authorization', `Bearer ${a.token}`);
      expect((await follow()).status).toBe(204);
      expect((await follow()).status).toBe(204);
      const rows = await db
        .select()
        .from(venueFollows)
        .where(
          and(eq(venueFollows.buyerId, a.id), isNull(venueFollows.deletedAt)),
        );
      expect(rows.length).toBe(1);

      const list = await request(app.getHttpServer())
        .get('/me/follows')
        .set('authorization', `Bearer ${a.token}`);
      expect(list.status).toBe(200);
      expect(list.body.length).toBe(1);
      expect(list.body[0].venueId).toBe(venue.id);
      expect(list.body[0].name).toBe('Pekara Ogled');
      expect(list.body[0].type).toBe('BAKERY');
      expect(list.body[0].logoUrl).toBeNull();

      expect(
        (
          await request(app.getHttpServer())
            .delete(`/me/follows/${venue.id}`)
            .set('authorization', `Bearer ${a.token}`)
        ).status,
      ).toBe(204);
      expect(
        (
          await request(app.getHttpServer())
            .get('/me/follows')
            .set('authorization', `Bearer ${a.token}`)
        ).body.length,
      ).toBe(0);
      expect((await follow()).status).toBe(204);
      expect(
        (
          await request(app.getHttpServer())
            .get('/me/follows')
            .set('authorization', `Bearer ${a.token}`)
        ).body.length,
      ).toBe(1);
    });

    it("usualPublishTime: the venue's EFFECTIVE template hour rides on the list (override beats chain default)", async () => {
      const buyer = await seedBuyer();
      const venue = await seedVenue('Sa šablonom');
      const bare = await seedVenue('Bez šablona');
      await db.insert(offerTemplates).values({
        chainId: venue.chainId,
        venueId: null,
        daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
        windowStartLocal: '19:30',
        windowEndLocal: '20:30',
        publishTimeLocal: '17:00',
      });
      // The venue opts OUT of the chain default with its own 12:00 template.
      await db.insert(offerTemplates).values({
        chainId: null,
        venueId: venue.id,
        daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
        windowStartLocal: '13:30',
        windowEndLocal: '14:30',
        publishTimeLocal: '12:00',
      });
      await db
        .update(venues)
        .set({ usesChainDefault: false })
        .where(eq(venues.id, venue.id));
      for (const target of [venue, bare]) {
        await request(app.getHttpServer())
          .put(`/me/follows/${target.id}`)
          .set('authorization', `Bearer ${buyer.token}`);
      }
      const res = await request(app.getHttpServer())
        .get('/me/follows')
        .set('authorization', `Bearer ${buyer.token}`);
      expect(res.status).toBe(200);
      const withTemplate = res.body.find(
        (row: { name: string }) => row.name === 'Sa šablonom',
      );
      const without = res.body.find(
        (row: { name: string }) => row.name === 'Bez šablona',
      );
      expect(withTemplate.usualPublishTime).toBe('12:00');
      expect(without.usualPublishTime).toBeNull();
    });

    it('follow of a missing/deleted venue → 404; follows are buyer-scoped (IDOR)', async () => {
      const a = await seedBuyer();
      const b = await seedBuyer();
      const venue = await seedVenue();
      expect(
        (
          await request(app.getHttpServer())
            .put(`/me/follows/018f9a1e-0000-7000-8000-00000000dead`)
            .set('authorization', `Bearer ${a.token}`)
        ).status,
      ).toBe(404);
      await request(app.getHttpServer())
        .put(`/me/follows/${venue.id}`)
        .set('authorization', `Bearer ${a.token}`);
      const bList = await request(app.getHttpServer())
        .get('/me/follows')
        .set('authorization', `Bearer ${b.token}`);
      expect(bList.body.length).toBe(0);
    });

    it('401 unauthenticated; 403 STAFF token on every route', async () => {
      const staff = await seedStaffToken();
      const routes: Array<[method: 'post' | 'get', path: string]> = [
        ['post', '/me/push-tokens'],
        ['post', '/me/push-tokens/unregister'],
        ['get', '/me/follows'],
      ];
      for (const [method, path] of routes) {
        const anon = await request(app.getHttpServer())[method](path);
        expect(anon.status).toBe(401);
        const asStaff = await request(app.getHttpServer())
          [method](path)
          .set('authorization', `Bearer ${staff}`);
        expect(asStaff.status).toBe(403);
      }
    });
  },
);
