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
  ratings,
  reservations,
  users,
  venues,
} from '@so/db/schema';
import argon2 from 'argon2';

import request from 'supertest';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import { buyerValues } from './fixtures';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'GET /admin/metrics (e2e, DB) — anti-fraud overview',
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
        'daily_offers',
        'reservations',
        'disputes',
        'ratings',
      ]);
    });

    let seq = 0;
    function belgradeToday(): string {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
    }
    async function seedAdminToken() {
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [admin] = await db
        .insert(users)
        .values({
          email: `admin${seq++}@x.test`,
          passwordHash,
          name: 'A',
          role: 'ADMIN',
          chainId: null,
        })
        .returning();
      if (!admin) throw new Error('admin');
      return tokens.signAccess({ sub: admin.id, kind: 'USER' });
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
    async function seedVenue(name: string) {
      const pib = `86${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: `Lanac ${name}`, pib, registrationNumber: pib })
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
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: belgradeToday(),
          bagCountTotal: 50,
          bagCountRemaining: 1,
          price: 400,
          status: 'PUBLISHED',
          windowStartUtc: new Date(Date.now() - 3600_000),
          windowEndUtc: new Date(Date.now() + 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      return { venue, offer };
    }
    async function seedOutcomes(
      venueId: string,
      dailyOfferId: string,
      spec: {
        collected?: number;
        autoClosed?: number;
        noShow?: number;
        venueClosedCancels?: number;
        staffErrorCancels?: number;
        stars?: number[];
      },
    ) {
      const [buyer] = await db
        .insert(buyers)
        .values(
          buyerValues({ phone: `+38163${String(seq++).padStart(7, '0')}` }),
        )
        .returning();
      if (!buyer) throw new Error('buyer');
      const rows: (typeof reservations.$inferInsert)[] = [];
      const push = (
        status: typeof reservations.$inferInsert.status,
        count: number,
        extra: Partial<typeof reservations.$inferInsert> = {},
      ) => {
        for (let i = 0; i < count; i++) {
          rows.push({
            dailyOfferId,
            venueId,
            buyerId: buyer.id,
            date: belgradeToday(),
            code: String(1000 + seq * 97 + rows.length).slice(-4),
            status,
            ...extra,
          });
        }
      };
      push('COLLECTED', spec.collected ?? 0, { collectedVia: 'VENUE_CODE' });
      push('AUTO_CLOSED', spec.autoClosed ?? 0);
      push('NO_SHOW', spec.noShow ?? 0, { noShowMarkedAt: new Date() });
      push('CANCELLED_BY_VENUE', spec.venueClosedCancels ?? 0, {
        cancellationReason: 'VENUE_CLOSED',
      });
      push('CANCELLED_BY_VENUE', spec.staffErrorCancels ?? 0, {
        cancellationReason: 'STAFF_ERROR',
      });
      const inserted = rows.length
        ? await db.insert(reservations).values(rows).returning({
            id: reservations.id,
            status: reservations.status,
          })
        : [];
      if (spec.stars?.length) {
        const collectedRows = inserted.filter(
          (row) => row.status === 'COLLECTED',
        );
        await db.insert(ratings).values(
          spec.stars.map((stars, i) => {
            const target = collectedRows[i];
            if (!target) throw new Error('not enough collected for ratings');
            return {
              reservationId: target.id,
              buyerId: buyer.id,
              venueId,
              stars,
            };
          }),
        );
      }
      return inserted;
    }
    const get = (token: string) =>
      request(app.getHttpServer())
        .get('/admin/metrics')
        .set('authorization', `Bearer ${token}`);

    it('computes per-venue rates, the red flag, dispute outcomes, score and rating; worst first', async () => {
      const admin = await seedAdminToken();
      // "Sumnjiv": 6/20 no-show (30% > 25%) + one proven-false dispute + one
      // open + weighted cancels.
      const bad = await seedVenue('Sumnjiva pekara');
      const badRows = await seedOutcomes(bad.venue.id, bad.offer.id, {
        collected: 12,
        autoClosed: 2,
        noShow: 6,
        venueClosedCancels: 2,
        stars: [5, 3],
      });
      const badNoShows = badRows.filter((row) => row.status === 'NO_SHOW');
      await db.insert(disputes).values([
        {
          reservationId: badNoShows[0]?.id ?? '',
          status: 'AUTO_RESOLVED_BUYER',
          openedAt: new Date(),
        },
        {
          reservationId: badNoShows[1]?.id ?? '',
          status: 'OPEN',
          openedAt: new Date(),
        },
        {
          reservationId: badNoShows[2]?.id ?? '',
          status: 'RESOLVED_VENUE',
          openedAt: new Date(),
        },
      ]);
      // Uredna: 19/20 collected, 1 no-show (5%).
      const good = await seedVenue('Uredna pekara');
      await seedOutcomes(good.venue.id, good.offer.id, {
        collected: 19,
        noShow: 1,
      });
      // Sveža: no outcomes at all.
      await seedVenue('Nova pekara');

      const res = await get(admin);
      expect(res.status).toBe(200);
      expect(res.body.venues.length).toBe(3);
      // Worst first; no-data last.
      expect(res.body.venues.map((v: { name: string }) => v.name)).toEqual([
        'Sumnjiva pekara',
        'Uredna pekara',
        'Nova pekara',
      ]);

      const [sus, ok, fresh] = res.body.venues;
      expect(sus.soldTotal).toBe(14); // 12 collected + 2 auto-closed (billing mirror)
      expect(sus.noShowCount).toBe(6);
      expect(sus.noShowRate).toBeCloseTo(6 / 20);
      expect(sus.redFlag).toBe(true);
      expect(sus.disputesOpen).toBe(1);
      expect(sus.disputesProvenFalse).toBe(1);
      expect(sus.disputesVenueFavour).toBe(1);
      // 2 × VENUE_CLOSED (weight 2) / 20 terminal outcomes = 0.2
      expect(sus.reliabilityScore).toBeCloseTo(0.2);
      expect(sus.rating).toEqual({ avg: 4, count: 2 });

      expect(ok.noShowRate).toBeCloseTo(0.05);
      expect(ok.redFlag).toBe(false);
      expect(ok.rating).toBeNull();

      expect(fresh.noShowRate).toBeNull();
      expect(fresh.redFlag).toBe(false);
      expect(fresh.reliabilityScore).toBeNull();

      // Network baseline: 7 no-shows over 40 terminal outcomes.
      expect(res.body.networkNoShowRate).toBeCloseTo(7 / 40);
      expect(res.body.redFlagCount).toBe(1);
    });

    it('red flag: reliability score above 0.5 flags a venue even with a clean no-show rate', async () => {
      // Ported from the removed /admin/venues?flagged filter —
      // the red flag lives here now, composed via @so/domain isVenueRedFlag.
      const admin = await seedAdminToken();
      // 1 STAFF_ERROR cancel (weight 3) over 5 collected outcomes → score 0.6
      // while noShowRate = 0 stays far below the 25% threshold.
      const flagged = await seedVenue('Nepouzdana pekara');
      await seedOutcomes(flagged.venue.id, flagged.offer.id, {
        collected: 5,
        staffErrorCancels: 1,
      });
      // Clean venue: sales only — must not be flagged.
      const clean = await seedVenue('Uredna pekara');
      await seedOutcomes(clean.venue.id, clean.offer.id, { collected: 4 });

      const res = await get(admin);
      expect(res.status).toBe(200);
      const byName = new Map(
        res.body.venues.map((v: { name: string }) => [v.name, v]),
      );
      const bad = byName.get('Nepouzdana pekara') as {
        redFlag: boolean;
        reliabilityScore: number;
        noShowRate: number;
      };
      expect(bad.reliabilityScore).toBeCloseTo(0.6);
      expect(bad.noShowRate).toBe(0);
      expect(bad.redFlag).toBe(true);
      const ok = byName.get('Uredna pekara') as { redFlag: boolean };
      expect(ok.redFlag).toBe(false);
      expect(res.body.redFlagCount).toBe(1);
    });

    it('red flag: a venue whose only history is venue-cancellations is flagged (score null)', async () => {
      // The null "no data" reliability convention must not let an
      // all-cancellations venue evade the flag; a venue with no reservations
      // at all stays unflagged.
      const admin = await seedAdminToken();
      const cancelsOnly = await seedVenue('Samo otkazuje');
      await seedOutcomes(cancelsOnly.venue.id, cancelsOnly.offer.id, {
        staffErrorCancels: 1,
        venueClosedCancels: 1,
      });
      await seedVenue('Prazna pekara');

      const res = await get(admin);
      expect(res.status).toBe(200);
      const byName = new Map(
        res.body.venues.map((v: { name: string }) => [v.name, v]),
      );
      const bad = byName.get('Samo otkazuje') as {
        redFlag: boolean;
        reliabilityScore: number | null;
      };
      expect(bad.reliabilityScore).toBeNull();
      expect(bad.redFlag).toBe(true);
      const empty = byName.get('Prazna pekara') as { redFlag: boolean };
      expect(empty.redFlag).toBe(false);
      expect(res.body.redFlagCount).toBe(1);
    });

    it('401 unauthenticated; 403 CHAIN_OWNER (ADMIN only)', async () => {
      expect(
        (await request(app.getHttpServer()).get('/admin/metrics')).status,
      ).toBe(401);
      const staff = await seedStaffToken();
      expect((await get(staff)).status).toBe(403);
    });
  },
);
