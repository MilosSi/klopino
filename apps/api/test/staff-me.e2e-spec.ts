import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import { chains, userVenues, users, venues } from '@so/db/schema';
import argon2 from 'argon2';
import request from 'supertest';

import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

describe.skipIf(!process.env.RUN_DB_TESTS)('Staff who-am-I (e2e, DB)', () => {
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
  async function seedChainWithVenue() {
    const pib = `96${String(seq++).padStart(6, '0')}`;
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
    return { chain, venue };
  }

  async function seedUser(
    chainId: string,
    role: 'CHAIN_OWNER' | 'VENUE_STAFF',
    venueId?: string,
  ) {
    const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
    const [user] = await db
      .insert(users)
      .values({
        chainId,
        email: `sm${seq++}@x.test`,
        passwordHash,
        name: 'Mika Mikić',
        role,
      })
      .returning();
    if (!user) throw new Error('user');
    if (venueId)
      await db.insert(userVenues).values({ userId: user.id, venueId });
    return user;
  }

  async function loginAgent(email: string) {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/auth/login').send({ email, password: 'pw' });
    return agent;
  }

  it('a venue worker sees their own identity — role, name, chainId; never passwordHash', async () => {
    const { chain, venue } = await seedChainWithVenue();
    const staff = await seedUser(chain.id, 'VENUE_STAFF', venue.id);
    const agent = await loginAgent(staff.email);

    const res = await agent.get('/users/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: staff.id,
      email: staff.email,
      name: 'Mika Mikić',
      role: 'VENUE_STAFF',
      chainId: chain.id,
      chainName: 'C',
      avatarUrl: null,
      venues: [{ id: venue.id, name: 'V' }],
    });
    expect(res.body).not.toHaveProperty('passwordHash');
  });

  it('a chain owner sees CHAIN_OWNER', async () => {
    const { chain } = await seedChainWithVenue();
    const owner = await seedUser(chain.id, 'CHAIN_OWNER');
    const agent = await loginAgent(owner.email);
    const res = await agent.get('/users/me');
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('CHAIN_OWNER');
  });

  it('401 unauthenticated', async () => {
    expect((await request(app.getHttpServer()).get('/users/me')).status).toBe(
      401,
    );
  });
});
