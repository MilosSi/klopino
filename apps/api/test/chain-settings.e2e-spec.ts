import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  auditEvents,
  chainPricing,
  chains,
  userVenues,
  users,
  venues,
} from '@so/db/schema';
import { billingPeriodOf, type StaffRole } from '@so/domain';
import argon2 from 'argon2';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import { MockStorageProvider } from './../src/infra/storage/providers/mock-storage.provider';
import { STORAGE_PROVIDER } from './../src/infra/storage/storage.types';

// „Podešavanja lanca" — the CHAIN_OWNER edits name/contacts/logo of their
// OWN chain; prices are read-only ("menja Klopino tim"); the logo follows the
// avatar pattern: presigned upload, verified key, superseded objects deleted.
describe.skipIf(!process.env.RUN_DB_TESTS)('Chain settings (e2e, DB)', () => {
  let app: NestExpressApplication;
  let db: DbClient;
  let storage: MockStorageProvider;

  beforeAll(async () => {
    storage = new MockStorageProvider(900);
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
      'audit_events',
      'buyers',
      'daily_offers',
      'reservations',
      'reservation_events',
      'billing_items',
      'strikes',
    ]);
  });

  let seq = 0;
  async function seedChain(name: string) {
    const pib = `95${String(seq++).padStart(6, '0')}`;
    const [chain] = await db
      .insert(chains)
      .values({
        name,
        pib,
        registrationNumber: pib,
        bagFee: 80,
        monthlyFeePerVenue: 1000,
      })
      .returning();
    if (!chain) throw new Error('chain');
    return chain;
  }

  async function seedUser(
    chainId: string,
    role: StaffRole,
    venueIds: string[] = [],
  ) {
    const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
    const [user] = await db
      .insert(users)
      .values({
        chainId,
        email: `cs${seq++}@x.test`,
        passwordHash,
        name: 'Osoba',
        role,
      })
      .returning();
    if (!user) throw new Error('user');
    if (venueIds.length > 0) {
      await db
        .insert(userVenues)
        .values(venueIds.map((venueId) => ({ userId: user.id, venueId })));
    }
    return user;
  }

  async function seedVenue(chainId: string) {
    const pib = `94${String(seq++).padStart(6, '0')}`;
    const [venue] = await db
      .insert(venues)
      .values({
        chainId,
        name: 'V',
        type: 'BAKERY',
        address: 'A',
        lat: 44,
        lng: 20,
        pib,
      })
      .returning();
    if (!venue) throw new Error('venue');
    return venue;
  }

  async function loginAgent(email: string) {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/auth/login').send({ email, password: 'pw' });
    return agent;
  }

  function pngHeader(width: number, height: number): Buffer {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = Buffer.alloc(25);
    ihdr.writeUInt32BE(13, 0);
    ihdr.write('IHDR', 4, 'ascii');
    ihdr.writeUInt32BE(width, 8);
    ihdr.writeUInt32BE(height, 12);
    ihdr[16] = 8;
    ihdr[17] = 6;
    return Buffer.concat([sig, ihdr]);
  }

  async function uploadLogo(
    agent: ReturnType<typeof request.agent>,
    chainId: string,
    width = 400,
    height = 400,
  ): Promise<string> {
    const res = await agent
      .post(`/chains/${chainId}/logo-upload-url`)
      .send({ contentType: 'image/png', ext: 'png' });
    expect(res.status).toBe(201);
    const key = (res.body as { key: string }).key;
    expect(key.startsWith(`chain-logos/${chainId}/`)).toBe(true);
    storage.put(key, pngHeader(width, height), 'image/png');
    return key;
  }

  async function auditCount() {
    const rows = await db
      .select({ id: auditEvents.id })
      .from(auditEvents)
      .where(eq(auditEvents.action, 'CHAIN_UPDATE'));
    return rows.length;
  }

  it('the owner reads the settings: identity, contacts, prices (read-only display)', async () => {
    const chain = await seedChain('Pekara Primer');
    const owner = await seedUser(chain.id, 'CHAIN_OWNER');
    const agent = await loginAgent(owner.email);

    const res = await agent.get(`/chains/${chain.id}/settings`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: chain.id,
      name: 'Pekara Primer',
      pib: chain.pib,
      contactEmail: null,
      contactPhone: null,
      logoUrl: null,
      feeModel: 'FIXED',
      bagFee: 80,
      bagFeePercentBp: null,
      monthlyFeePerVenue: 1000,
    });
  });

  it('a PERCENT chain shows the model + bp (read-only) to the owner', async () => {
    const chain = await seedChain('Pekara Primer');
    const owner = await seedUser(chain.id, 'CHAIN_OWNER');
    await db.insert(chainPricing).values({
      chainId: chain.id,
      feeModel: 'PERCENT',
      bagFee: null,
      bagFeePercentBp: 1250,
      monthlyFeePerVenue: 1500,
      validFromPeriod: billingPeriodOf(new Date()),
    });
    const agent = await loginAgent(owner.email);
    const res = await agent.get(`/chains/${chain.id}/settings`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      feeModel: 'PERCENT',
      bagFee: null,
      bagFeePercentBp: 1250,
      monthlyFeePerVenue: 1500,
    });
  });

  it('displayed prices resolve effective-dated chain pricing, not the legacy columns', async () => {
    const chain = await seedChain('Pekara Primer');
    const owner = await seedUser(chain.id, 'CHAIN_OWNER');
    // An admin pricing row effective for the CURRENT period must be what the
    // owner sees — the legacy chains columns (80/1000) are only the fallback.
    await db.insert(chainPricing).values({
      chainId: chain.id,
      bagFee: 95,
      monthlyFeePerVenue: 1500,
      validFromPeriod: billingPeriodOf(new Date()),
    });
    const agent = await loginAgent(owner.email);

    const res = await agent.get(`/chains/${chain.id}/settings`);
    expect(res.status).toBe(200);
    expect(res.body.bagFee).toBe(95);
    expect(res.body.monthlyFeePerVenue).toBe(1500);
  });

  it('updates name + contacts (audited), clears them with null, stays idempotent', async () => {
    const chain = await seedChain('Pekara Primer');
    const owner = await seedUser(chain.id, 'CHAIN_OWNER');
    const agent = await loginAgent(owner.email);

    const updated = await agent.patch(`/chains/${chain.id}/settings`).send({
      name: 'Primer & Uzorak',
      contactEmail: 'info@pekaraprimer.test',
      contactPhone: '+381601112233',
    });
    expect(updated.status).toBe(200);
    expect(updated.body.name).toBe('Primer & Uzorak');
    expect(updated.body.contactEmail).toBe('info@pekaraprimer.test');
    expect(await auditCount()).toBe(1);

    // Same values again → no state change, no audit spam.
    await agent.patch(`/chains/${chain.id}/settings`).send({
      name: 'Primer & Uzorak',
      contactEmail: 'info@pekaraprimer.test',
    });
    expect(await auditCount()).toBe(1);

    const cleared = await agent
      .patch(`/chains/${chain.id}/settings`)
      .send({ contactEmail: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.contactEmail).toBeNull();
  });

  it('contactPhone rejects non-phone garbage (letters) with 400', async () => {
    const chain = await seedChain('Validacija');
    const owner = await seedUser(chain.id, 'CHAIN_OWNER');
    const agent = await loginAgent(owner.email);

    const garbage = await agent
      .patch(`/chains/${chain.id}/settings`)
      .send({ contactPhone: '46456465fd4654sadasda' });
    expect(garbage.status).toBe(400);

    // A real formatted number still passes.
    const ok = await agent
      .patch(`/chains/${chain.id}/settings`)
      .send({ contactPhone: '011/324-5678' });
    expect(ok.status).toBe(200);
    expect(ok.body.contactPhone).toBe('011/324-5678');
  });

  it('prices are NOT editable through the owner surface', async () => {
    const chain = await seedChain('Pekara Primer');
    const owner = await seedUser(chain.id, 'CHAIN_OWNER');
    const agent = await loginAgent(owner.email);

    // Unknown fields are stripped; a price-only request is an empty update.
    const res = await agent
      .patch(`/chains/${chain.id}/settings`)
      .send({ bagFee: 1, monthlyFeePerVenue: 1 });
    expect(res.status).toBe(400);
    const after = await agent.get(`/chains/${chain.id}/settings`);
    expect(after.body.bagFee).toBe(80);
    expect(after.body.monthlyFeePerVenue).toBe(1000);
  });

  it('logo: set, replace, clear — superseded objects never survive', async () => {
    const chain = await seedChain('Pekara Primer');
    const owner = await seedUser(chain.id, 'CHAIN_OWNER');
    const agent = await loginAgent(owner.email);

    const first = await uploadLogo(agent, chain.id);
    const set = await agent
      .patch(`/chains/${chain.id}/settings`)
      .send({ logoKey: first });
    expect(set.status).toBe(200);
    expect(set.body.logoUrl).toBeTruthy();

    const second = await uploadLogo(agent, chain.id);
    expect(
      (
        await agent
          .patch(`/chains/${chain.id}/settings`)
          .send({ logoKey: second })
      ).status,
    ).toBe(200);
    expect(await storage.head(first)).toBeNull();
    expect(await storage.head(second)).not.toBeNull();

    const cleared = await agent
      .patch(`/chains/${chain.id}/settings`)
      .send({ logoKey: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.logoUrl).toBeNull();
    expect(await storage.head(second)).toBeNull();
  });

  it('a foreign-namespace logo key is refused (403) and the victim object survives', async () => {
    const chain = await seedChain('Pekara Primer');
    const other = await seedChain('Kifla');
    const owner = await seedUser(chain.id, 'CHAIN_OWNER');
    const agent = await loginAgent(owner.email);
    const victimKey = `chain-logos/${other.id}/victim.png`;
    storage.put(victimKey, pngHeader(300, 300), 'image/png');

    const res = await agent
      .patch(`/chains/${chain.id}/settings`)
      .send({ logoKey: victimKey });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('STORAGE_KEY_NOT_ALLOWED');
    expect(await storage.head(victimKey)).not.toBeNull();
  });

  it('IDOR + guards: another chain 404, venue roles 403, anon 401', async () => {
    const chain = await seedChain('Pekara Primer');
    const other = await seedChain('Kifla');
    const owner = await seedUser(chain.id, 'CHAIN_OWNER');
    const otherOwner = await seedUser(other.id, 'CHAIN_OWNER');
    const venue = await seedVenue(chain.id);
    const venueOwner = await seedUser(chain.id, 'VENUE_OWNER', [venue.id]);

    const otherAgent = await loginAgent(otherOwner.email);
    expect((await otherAgent.get(`/chains/${chain.id}/settings`)).status).toBe(
      404,
    );
    expect(
      (
        await otherAgent
          .patch(`/chains/${chain.id}/settings`)
          .send({ name: 'X' })
      ).status,
    ).toBe(404);

    const venueOwnerAgent = await loginAgent(venueOwner.email);
    expect(
      (await venueOwnerAgent.get(`/chains/${chain.id}/settings`)).status,
    ).toBe(403);
    expect(
      (
        await venueOwnerAgent
          .post(`/chains/${chain.id}/logo-upload-url`)
          .send({ contentType: 'image/png', ext: 'png' })
      ).status,
    ).toBe(403);

    expect(
      (await request(app.getHttpServer()).get(`/chains/${chain.id}/settings`))
        .status,
    ).toBe(401);
    void owner;
  });
});
