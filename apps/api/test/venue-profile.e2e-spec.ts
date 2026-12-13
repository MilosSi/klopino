import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import { chains, users, userVenues, venues } from '@so/db/schema';
import argon2 from 'argon2';
import request from 'supertest';

import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Venue profile detail + update (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;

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
        'user_venues',
        'buyers',
        'daily_offers',
        'reservations',
        'reservation_events',
        'billing_items',
        'strikes',
      ]);
    });

    let seq = 0;
    async function seedVenueWithOwner() {
      const pib = `95${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'C', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [owner] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `o${seq}@x.test`,
          passwordHash,
          name: 'O',
          role: 'CHAIN_OWNER',
        })
        .returning();
      const [venue] = await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'V',
          type: 'BAKERY',
          address: 'A',
          lat: 44,
          lng: 20,
        })
        .returning();
      if (!owner || !venue) throw new Error('seed');
      return { chain, owner, venue };
    }

    async function ownerAgent(email: string) {
      const agent = request.agent(app.getHttpServer());
      await agent.post('/auth/login').send({ email, password: 'pw' });
      return agent;
    }

    it('owner reads detail (no pib — chain-level now) and updates name; status ignored', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const agent = await ownerAgent(owner.email);
      const detail = await agent.get(`/venues/${venue.id}`);
      expect(detail.status).toBe(200);
      expect(detail.body).not.toHaveProperty('pib');
      // A stray pib in the PATCH body proves an old client still works — Zod
      // strips the unknown key silently (PIB now belongs to the chain).
      const upd = await agent
        .patch(`/venues/${venue.id}`)
        .send({ name: 'Nova Pekara', pib: '99999999', status: 'SUSPENDED' });
      expect(upd.status).toBe(200);
      expect(upd.body.name).toBe('Nova Pekara');
      expect(upd.body).not.toHaveProperty('pib');
      expect(upd.body.status).toBe('ONBOARDING'); // unchanged
    });

    it('owner sets, reads back and clears the bag description (O12)', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const agent = await ownerAgent(owner.email);
      const set = await agent
        .patch(`/venues/${venue.id}`)
        .send({ bagDescription: 'Naše kese pune su kifli i projica.' });
      expect(set.status).toBe(200);
      expect(set.body.bagDescription).toBe(
        'Naše kese pune su kifli i projica.',
      );
      // Clearing (null) falls the buyer app back to the generic per-type copy.
      const cleared = await agent
        .patch(`/venues/${venue.id}`)
        .send({ bagDescription: null });
      expect(cleared.status).toBe(200);
      expect(cleared.body.bagDescription).toBeNull();
      // Over 500 chars is refused by the contract.
      const tooLong = await agent
        .patch(`/venues/${venue.id}`)
        .send({ bagDescription: 'x'.repeat(501) });
      expect(tooLong.status).toBe(400);
    });

    it('owner toggles usesChainDefault (the venue picks its offer source)', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const agent = await ownerAgent(owner.email);
      const off = await agent
        .patch(`/venues/${venue.id}`)
        .send({ usesChainDefault: false });
      expect(off.status).toBe(200);
      expect(off.body.usesChainDefault).toBe(false);
      const on = await agent
        .patch(`/venues/${venue.id}`)
        .send({ usesChainDefault: true });
      expect(on.body.usesChainDefault).toBe(true);
    });

    it('owner toggles publishingPaused and deactivated (the two owner switches)', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const agent = await ownerAgent(owner.email);
      const paused = await agent
        .patch(`/venues/${venue.id}`)
        .send({ publishingPaused: true });
      expect(paused.status).toBe(200);
      expect(paused.body.publishingPaused).toBe(true);
      expect(paused.body.deactivated).toBe(false);

      const gone = await agent
        .patch(`/venues/${venue.id}`)
        .send({ deactivated: true, publishingPaused: false });
      expect(gone.body.deactivated).toBe(true);
      expect(gone.body.publishingPaused).toBe(false);
    });

    it('STAFF cannot read/update profile (403)', async () => {
      const { chain, venue } = await seedVenueWithOwner();
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [staff] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `st${seq}@x.test`,
          passwordHash,
          name: 'S',
          role: 'VENUE_STAFF',
        })
        .returning();
      if (!staff) throw new Error('staff');
      await db
        .insert(userVenues)
        .values({ userId: staff.id, venueId: venue.id });
      const agent = request.agent(app.getHttpServer());
      await agent
        .post('/auth/login')
        .send({ email: staff.email, password: 'pw' });
      expect((await agent.get(`/venues/${venue.id}`)).status).toBe(403);
      expect(
        (await agent.patch(`/venues/${venue.id}`).send({ name: 'x' })).status,
      ).toBe(403);
    });

    it('IDOR: owner A cannot read venue B detail (404)', async () => {
      const a = await seedVenueWithOwner();
      const b = await seedVenueWithOwner();
      const agentA = await ownerAgent(a.owner.email);
      expect((await agentA.get(`/venues/${b.venue.id}`)).status).toBe(404);
    });

    it('401 unauthenticated', async () => {
      const { venue } = await seedVenueWithOwner();
      expect(
        (await request(app.getHttpServer()).get(`/venues/${venue.id}`)).status,
      ).toBe(401);
    });
  },
);
