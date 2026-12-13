import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import argon2 from 'argon2';
import { type DbClient } from '@so/db/client';
import { chains, users, venues } from '@so/db/schema';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

describe('Venues (e2e)', () => {
  let app: NestExpressApplication;
  let db: DbClient;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      // The suite logs in once per test — with the trial tests that now
      // exceeds the auth rate limit, so disable throttling here (it has its
      // own dedicated suite: throttler.e2e-spec).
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

  afterAll(async () => {
    await app.close();
  });

  // Use timestamp + counter so values never collide across runs or re-runs.
  const runTag = String(Date.now()).slice(-7);
  let counter = 0;
  /** Unique 9-digit PIB safe across parallel test runs and re-runs. */
  const nextPib = (): string =>
    `${runTag}${counter++}`.slice(-9).padStart(9, '0');

  /** Seed a chain + CHAIN_OWNER user, return { chainId, email, password }. */
  async function seedChainOwner(chainTrial?: {
    trialDays?: number;
    trialStartMode?: 'FIRST_PUBLISH' | 'ACTIVATION';
    trialUntil?: Date;
  }): Promise<{
    chainId: string;
    email: string;
    password: string;
  }> {
    const idx = counter;
    const pib = nextPib();
    const [chain] = await db
      .insert(chains)
      .values({
        name: 'Venue Test Chain',
        pib,
        registrationNumber: pib,
        ...(chainTrial ?? {}),
      })
      .returning();
    if (!chain) throw new Error('expected a chain');

    const email = `owner-${runTag}-${idx}@test.local`;
    const password = 'Test1234!';
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    await db.insert(users).values({
      chainId: chain.id,
      email,
      passwordHash,
      name: 'Test Owner',
      role: 'CHAIN_OWNER',
    });

    return { chainId: chain.id, email, password };
  }

  it('rejects an unauthenticated POST /venues with 401', async () => {
    const res = await request(app.getHttpServer())
      .post('/venues')
      .send({ name: '', type: 'CAFE', pib: 'abc' });
    expect(res.status).toBe(401);
  });

  // Real-DB path. Needs Postgres (docker compose up) + migrations applied.
  // Needs Postgres: runs under `pnpm test:db` (RUN_DB_TESTS=1, the CI db job).
  describe.skipIf(!process.env.RUN_DB_TESTS)('with a real database', () => {
    it('creates and lists a venue (authenticated CHAIN_OWNER)', async () => {
      const { email, password } = await seedChainOwner();
      const agent = request.agent(app.getHttpServer());

      // Log in — sets httpOnly access_token cookie on the agent
      const login = await agent.post('/auth/login').send({ email, password });
      expect(login.status).toBe(204);

      // POST /venues — no x-chain-id header; chainId comes from the session.
      // No pib — PIB now belongs to the chain, not the venue.
      const created = await agent.post('/venues').send({
        name: 'Pekara Test',
        type: 'BAKERY',
        address: 'Testna 1, Beograd',
        lat: 44.8,
        lng: 20.4,
      });
      expect(created.status).toBe(201);
      expect(created.body.id).toBeDefined();
      // A venue added by a chain owner launches ACTIVE — the contract lives
      // on the chain, so serving and the monthly fee start immediately.
      expect(created.body.status).toBe('ACTIVE');

      // GET /venues — scoped to the chain owner's chain
      const list = await agent.get('/venues');
      expect(list.status).toBe(200);
      expect(Array.isArray(list.body)).toBe(true);
      const found = (list.body as Array<Record<string, unknown>>).find(
        (v) => v.id === created.body.id,
      );
      expect(found).toBeDefined();
    });

    it('GET /venues never leaks PII or business metrics', async () => {
      const { email, password } = await seedChainOwner();
      const agent = request.agent(app.getHttpServer());

      const login = await agent.post('/auth/login').send({ email, password });
      expect(login.status).toBe(204);

      // A stray pib is sent to prove an old client body still works — Zod
      // strips the unknown key silently (PIB now belongs to the chain).
      const created = await agent.post('/venues').send({
        name: 'Pekara Privatnost',
        type: 'BAKERY',
        address: 'Tajna 9, Beograd',
        lat: 44.81,
        lng: 20.46,
        pib: nextPib(),
      });
      expect(created.status).toBe(201);
      // even the creator's own response must not echo PII back
      expect(created.body).not.toHaveProperty('pib');
      expect(created.body.fiscalArticleName).toBeUndefined();
      expect(created.body.collectedBagsTotal).toBeUndefined();

      const list = await agent.get('/venues');
      const mine = (list.body as Array<Record<string, unknown>>).find(
        (v) => v.id === created.body.id,
      );
      expect(mine).toBeDefined();
      expect(mine).toMatchObject({ name: 'Pekara Privatnost', lat: 44.81 });
      for (const leaked of [
        'pib',
        'fiscalArticleName',
        'collectedBagsTotal',
        'chainId',
      ]) {
        expect(leaked in (mine as object)).toBe(false);
      }
    });

    it('a new venue gets the default fiscal article name in its owner detail', async () => {
      const { email, password } = await seedChainOwner();
      const agent = request.agent(app.getHttpServer());
      await agent.post('/auth/login').send({ email, password });

      const created = await agent.post('/venues').send({
        name: 'Pekara Fiskal',
        type: 'BAKERY',
        address: 'Fiskalna 1, Beograd',
        lat: 44.81,
        lng: 20.46,
      });
      expect(created.status).toBe(201);

      const detail = await agent.get(`/venues/${created.body.id}`);
      expect(detail.status).toBe(200);
      expect(detail.body.fiscalArticleName).toBe('Klopino kesa');
    });

    it('IDOR: chain owner A cannot see chain owner B venues in GET /venues', async () => {
      const ownerA = await seedChainOwner();
      const ownerB = await seedChainOwner();

      const agentA = request.agent(app.getHttpServer());
      const agentB = request.agent(app.getHttpServer());

      await agentA
        .post('/auth/login')
        .send({ email: ownerA.email, password: ownerA.password });
      await agentB
        .post('/auth/login')
        .send({ email: ownerB.email, password: ownerB.password });

      // Owner A creates a venue (positive: must appear in A's own list)
      const createdByA = await agentA.post('/venues').send({
        name: 'Pekara A',
        type: 'BAKERY',
        address: 'A ulica 1, Beograd',
        lat: 44.82,
        lng: 20.47,
      });
      expect(createdByA.status).toBe(201);

      // Owner B creates a venue (negative: must NOT appear in A's list)
      const createdByB = await agentB.post('/venues').send({
        name: 'Pekara B',
        type: 'BAKERY',
        address: 'B ulica 1, Beograd',
        lat: 44.83,
        lng: 20.48,
      });
      expect(createdByB.status).toBe(201);

      // Owner A's list must contain A's venue AND exclude B's venue.
      const listA = await agentA.get('/venues');
      expect(listA.status).toBe(200);
      const body = listA.body as Array<Record<string, unknown>>;
      const ownVenue = body.find((v) => v.id === createdByA.body.id);
      expect(ownVenue).toBeDefined(); // positive: A sees A's own venue
      const crossVenue = body.find((v) => v.id === createdByB.body.id);
      expect(crossVenue).toBeUndefined(); // negative: A cannot see B's venue
    });

    // ── trial start on venue create ─────────────────────────────────

    const DAY_MS = 86_400_000;

    async function createVenueAndReadTrial(owner: {
      email: string;
      password: string;
    }): Promise<{ trialEndsAt: Date | null; trialStartedAt: Date | null }> {
      const agent = request.agent(app.getHttpServer());
      const login = await agent
        .post('/auth/login')
        .send({ email: owner.email, password: owner.password });
      expect(login.status).toBe(204);
      const created = await agent.post('/venues').send({
        name: 'Pekara Trial',
        type: 'BAKERY',
        address: 'Probna 1, Beograd',
        lat: 44.8,
        lng: 20.4,
      });
      expect(created.status).toBe(201);
      const [row] = await db
        .select({
          trialEndsAt: venues.trialEndsAt,
          trialStartedAt: venues.trialStartedAt,
          pib: venues.pib,
        })
        .from(venues)
        .where(eq(venues.id, created.body.id as string));
      if (!row) throw new Error('expected a venue');
      // DB-level lock: create never writes pib anymore (chain-level now).
      expect(row.pib).toBeNull();
      return {
        trialEndsAt: row.trialEndsAt,
        trialStartedAt: row.trialStartedAt,
      };
    }

    it('FIRST_PUBLISH chain (default) → a created venue has NO trial yet', async () => {
      const owner = await seedChainOwner(); // defaults: FIRST_PUBLISH, 30 days
      const { trialEndsAt, trialStartedAt } =
        await createVenueAndReadTrial(owner);
      expect(trialEndsAt).toBeNull();
      expect(trialStartedAt).toBeNull(); // FIRST_PUBLISH mode: create never triggers
    });

    it('ACTIVATION chain → create starts the trial at now + trialDays', async () => {
      const owner = await seedChainOwner({
        trialStartMode: 'ACTIVATION',
        trialDays: 30,
      });
      const before = Date.now();
      const { trialEndsAt, trialStartedAt } =
        await createVenueAndReadTrial(owner);
      const after = Date.now();
      expect(trialEndsAt).not.toBeNull();
      expect(trialEndsAt?.getTime()).toBeGreaterThanOrEqual(
        before + 30 * DAY_MS - 60_000,
      );
      expect(trialEndsAt?.getTime()).toBeLessThanOrEqual(
        after + 30 * DAY_MS + 60_000,
      );
      expect(trialStartedAt).not.toBeNull();
    });

    // A venue without a trial is billed from its very first day — no exceptions.
    // ACTIVATION + trialDays 0 → NULL, never `now`, but trialStartedAt still
    // records that the trigger fired.
    it('ACTIVATION chain with trialDays 0 → create leaves trialEndsAt NULL (no trial), trialStartedAt set', async () => {
      const owner = await seedChainOwner({
        trialStartMode: 'ACTIVATION',
        trialDays: 0,
      });
      const { trialEndsAt, trialStartedAt } =
        await createVenueAndReadTrial(owner);
      expect(trialEndsAt).toBeNull();
      expect(trialStartedAt).not.toBeNull();
    });

    it('ACTIVATION chain with a future negotiated date → trialEndsAt is EXACTLY that date', async () => {
      const until = new Date(Date.now() + 90 * DAY_MS);
      const owner = await seedChainOwner({
        trialStartMode: 'ACTIVATION',
        trialDays: 30,
        trialUntil: until,
      });
      const { trialEndsAt } = await createVenueAndReadTrial(owner);
      expect(trialEndsAt?.getTime()).toBe(until.getTime());
    });

    it('GET /venues carries trialEndsAt — the venue-shell „Probni period" pill feed', async () => {
      const until = new Date(Date.now() + 45 * DAY_MS);
      const owner = await seedChainOwner({
        trialStartMode: 'ACTIVATION',
        trialDays: 45,
        trialUntil: until,
      });
      const agent = request.agent(app.getHttpServer());
      const login = await agent
        .post('/auth/login')
        .send({ email: owner.email, password: owner.password });
      expect(login.status).toBe(204);
      const created = await agent.post('/venues').send({
        name: 'Pekara Pilula',
        type: 'BAKERY',
        address: 'Probna 2, Beograd',
        lat: 44.8,
        lng: 20.4,
      });
      expect(created.status).toBe(201);

      const list = await agent.get('/venues');
      expect(list.status).toBe(200);
      const mine = (list.body as Array<Record<string, unknown>>).find(
        (v) => v.id === created.body.id,
      );
      expect(mine).toBeDefined();
      expect(mine?.trialEndsAt).toBe(until.toISOString());
    });

    it('rejects an invalid venue body with 400 (ZodValidationPipe)', async () => {
      const { email, password } = await seedChainOwner();
      const agent = request.agent(app.getHttpServer());
      const login = await agent.post('/auth/login').send({ email, password });
      expect(login.status).toBe(204);

      // Missing required fields — ZodValidationPipe must reject before any DB write
      const res = await agent.post('/venues').send({ name: '' });
      expect(res.status).toBe(400);
    });
  });
});
