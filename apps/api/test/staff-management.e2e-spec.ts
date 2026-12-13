import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import { auditEvents, chains, userVenues, users, venues } from '@so/db/schema';
import type { StaffRole } from '@so/domain';
import argon2 from 'argon2';
import request from 'supertest';
import { and, eq, isNull } from 'drizzle-orm';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import { MockStorageProvider } from './../src/infra/storage/providers/mock-storage.provider';
import { STORAGE_PROVIDER } from './../src/infra/storage/storage.types';

// „Zaposleni" — staff management surface. Model: an actor sees a
// user when their venue scopes overlap, but EDITS only assignments on venues the
// actor controls (canAssignRole per venue). A worker in A+B+C managed by the
// owner of C keeps A and B untouched, always. Offboard soft-deletes assignments
// within the actor's authority — the account survives.
describe.skipIf(!process.env.RUN_DB_TESTS)('Staff management (e2e, DB)', () => {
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
    const pib = `97${String(seq++).padStart(6, '0')}`;
    const [chain] = await db
      .insert(chains)
      .values({ name, pib, registrationNumber: pib })
      .returning();
    if (!chain) throw new Error('chain');
    return chain;
  }

  async function seedVenue(chainId: string, name: string) {
    const pib = `98${String(seq++).padStart(6, '0')}`;
    const [venue] = await db
      .insert(venues)
      .values({
        chainId,
        name,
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

  async function seedUser(
    chainId: string | null,
    role: StaffRole,
    name: string,
    venueIds: string[] = [],
  ) {
    const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
    const [user] = await db
      .insert(users)
      .values({ chainId, email: `st${seq++}@x.test`, passwordHash, name, role })
      .returning();
    if (!user) throw new Error('user');
    if (venueIds.length > 0) {
      await db
        .insert(userVenues)
        .values(venueIds.map((venueId) => ({ userId: user.id, venueId })));
    }
    return user;
  }

  async function loginAgent(email: string) {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/auth/login').send({ email, password: 'pw' });
    return agent;
  }

  /** Active (non-deleted) venue ids assigned to a user, straight from the DB. */
  async function activeAssignments(userId: string): Promise<string[]> {
    const rows = await db
      .select({ venueId: userVenues.venueId })
      .from(userVenues)
      .where(and(eq(userVenues.userId, userId), isNull(userVenues.deletedAt)));
    return rows.map((r) => r.venueId).sort();
  }

  async function auditCount(
    action: 'USER_UPDATE' | 'USER_OFFBOARD' | 'USER_DELETE',
  ) {
    const rows = await db
      .select({ id: auditEvents.id })
      .from(auditEvents)
      .where(eq(auditEvents.action, action));
    return rows.length;
  }

  /** Minimal valid PNG header (image-size reads w/h from IHDR; no pixels needed). */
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

  /** Full avatar round-trip up to a verified stored object; returns the key. */
  async function uploadAvatar(
    agent: ReturnType<typeof request.agent>,
    targetId: string,
    width = 400,
    height = 400,
  ): Promise<string> {
    const res = await agent
      .post(`/users/${targetId}/avatar-upload-url`)
      .send({ contentType: 'image/png', ext: 'png' });
    expect(res.status).toBe(201);
    const key = (res.body as { key: string }).key;
    expect(key.startsWith(`avatars/${targetId}/`)).toBe(true);
    storage.put(key, pngHeader(width, height), 'image/png');
    return key;
  }

  /** The standard fixture: chain with 4 venues, one worker spanning A+B+C. */
  async function seedFixture() {
    const chain = await seedChain('Pekara Primer');
    const venueA = await seedVenue(chain.id, 'Pekara A');
    const venueB = await seedVenue(chain.id, 'Pekara B');
    const venueC = await seedVenue(chain.id, 'Pekara C');
    const venueC2 = await seedVenue(chain.id, 'Pekara C2');
    const chainOwner = await seedUser(chain.id, 'CHAIN_OWNER', 'Vlasnik Lanca');
    const venueOwnerC = await seedUser(chain.id, 'VENUE_OWNER', 'Vlasnik C', [
      venueC.id,
      venueC2.id,
    ]);
    const workerABC = await seedUser(chain.id, 'VENUE_STAFF', 'Radnik ABC', [
      venueA.id,
      venueB.id,
      venueC.id,
    ]);
    const workerA = await seedUser(chain.id, 'VENUE_STAFF', 'Radnik A', [
      venueA.id,
    ]);
    return {
      chain,
      venueA,
      venueB,
      venueC,
      venueC2,
      chainOwner,
      venueOwnerC,
      workerABC,
      workerA,
    };
  }

  interface StaffItem {
    id: string;
    name: string;
    email: string;
    role: string;
    venues: Array<{ id: string; name: string }>;
    manageable: boolean;
  }
  const byId = (body: StaffItem[], id: string) => body.find((u) => u.id === id);
  const venueIdsOf = (item: StaffItem | undefined) =>
    (item?.venues ?? []).map((v) => v.id).sort();

  describe('GET /users', () => {
    it('CHAIN_OWNER lists the whole chain with venue assignments — never another chain', async () => {
      const f = await seedFixture();
      const otherChain = await seedChain('Kifla');
      const otherVenue = await seedVenue(otherChain.id, 'Kifla X');
      await seedUser(otherChain.id, 'VENUE_STAFF', 'Tudji Radnik', [
        otherVenue.id,
      ]);

      const agent = await loginAgent(f.chainOwner.email);
      const res = await agent.get('/users');
      expect(res.status).toBe(200);
      const items = res.body as StaffItem[];
      expect(items.map((u) => u.id).sort()).toEqual(
        [
          f.chainOwner.id,
          f.venueOwnerC.id,
          f.workerABC.id,
          f.workerA.id,
        ].sort(),
      );
      expect(venueIdsOf(byId(items, f.workerABC.id))).toEqual(
        [f.venueA.id, f.venueB.id, f.venueC.id].sort(),
      );
      // Chain owner has no assignments — chain-scoped by role.
      expect(venueIdsOf(byId(items, f.chainOwner.id))).toEqual([]);
      // Venue names ride along for display.
      const abc = byId(items, f.workerABC.id);
      expect(abc?.venues.map((v) => v.name).sort()).toEqual([
        'Pekara A',
        'Pekara B',
        'Pekara C',
      ]);
      for (const item of items) {
        expect(item).not.toHaveProperty('passwordHash');
      }
    });

    it('VENUE_OWNER lists ALL venue-level accounts of the chain (rotation!), never chain owners', async () => {
      // The A+B worker must be findable by the owner of C to START working at
      // C — chain-wide visibility, per-venue authority.
      const f = await seedFixture();
      const otherChain = await seedChain('Kifla');
      const otherVenue = await seedVenue(otherChain.id, 'Kifla X');
      await seedUser(otherChain.id, 'VENUE_STAFF', 'Tudji Radnik', [
        otherVenue.id,
      ]);

      const agent = await loginAgent(f.venueOwnerC.email);
      const res = await agent.get('/users');
      expect(res.status).toBe(200);
      const items = res.body as StaffItem[];
      // Every venue-level account of the chain — even the A-only worker with
      // no overlap. Chain owners and other chains stay out.
      expect(items.map((u) => u.id).sort()).toEqual(
        [f.venueOwnerC.id, f.workerABC.id, f.workerA.id].sort(),
      );
      // Transparency: the worker's full assignment set is visible (A, B, C).
      expect(venueIdsOf(byId(items, f.workerABC.id))).toEqual(
        [f.venueA.id, f.venueB.id, f.venueC.id].sort(),
      );
    });

    it('flags which rows the actor may manage — never self, never a chain-level account', async () => {
      const f = await seedFixture();
      const manageableOf = (items: StaffItem[]) =>
        Object.fromEntries(items.map((u) => [u.id, u.manageable]));

      const chainList = (
        await (await loginAgent(f.chainOwner.email)).get('/users')
      ).body as StaffItem[];
      expect(manageableOf(chainList)).toEqual({
        [f.chainOwner.id]: false,
        [f.venueOwnerC.id]: true,
        [f.workerABC.id]: true,
        [f.workerA.id]: true,
      });

      const venueOwnerList = (
        await (await loginAgent(f.venueOwnerC.email)).get('/users')
      ).body as StaffItem[];
      expect(manageableOf(venueOwnerList)).toEqual({
        [f.venueOwnerC.id]: false,
        [f.workerABC.id]: true,
        [f.workerA.id]: true,
      });
    });

    it('an offboarded account stays visible to BOTH owner levels (re-hire path)', async () => {
      const f = await seedFixture();
      await db
        .update(userVenues)
        .set({ deletedAt: new Date() })
        .where(eq(userVenues.userId, f.workerABC.id));

      const ownerList = (
        await (await loginAgent(f.chainOwner.email)).get('/users')
      ).body as StaffItem[];
      expect(venueIdsOf(byId(ownerList, f.workerABC.id))).toEqual([]);

      const venueOwnerList = (
        await (await loginAgent(f.venueOwnerC.email)).get('/users')
      ).body as StaffItem[];
      expect(venueIdsOf(byId(venueOwnerList, f.workerABC.id))).toEqual([]);
    });

    it('rotation: the owner of C adds venue C to the A+B worker without touching A or B', async () => {
      const f = await seedFixture();
      // workerA works at A only; the owner of C+C2 can now SEE and extend them.
      const agent = await loginAgent(f.venueOwnerC.email);
      const res = await agent
        .patch(`/users/${f.workerA.id}`)
        .send({ venueIds: [f.venueC.id] });
      expect(res.status).toBe(200);
      expect(await activeAssignments(f.workerA.id)).toEqual(
        [f.venueA.id, f.venueC.id].sort(),
      );
    });

    it('VENUE_STAFF gets 403; unauthenticated 401', async () => {
      const f = await seedFixture();
      const staffAgent = await loginAgent(f.workerA.email);
      expect((await staffAgent.get('/users')).status).toBe(403);
      expect((await request(app.getHttpServer()).get('/users')).status).toBe(
        401,
      );
    });
  });

  describe('GET /users/me', () => {
    it('returns avatarUrl (null without a photo) and the active venue assignments', async () => {
      const chain = await seedChain('Pekara Primer');
      const venueA = await seedVenue(chain.id, 'Vračar');
      const venueB = await seedVenue(chain.id, 'Zemun');
      const worker = await seedUser(chain.id, 'VENUE_STAFF', 'Ana', [
        venueA.id,
        venueB.id,
      ]);

      const agent = await loginAgent(worker.email);
      const res = await agent.get('/users/me');
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        name: 'Ana',
        role: 'VENUE_STAFF',
        avatarUrl: null,
      });
      expect(
        (res.body.venues as Array<{ name: string }>).map((v) => v.name).sort(),
      ).toEqual(['Vračar', 'Zemun']);
    });

    it('a chain owner gets an empty venues array (whole-chain scope)', async () => {
      const chain = await seedChain('Pekara Primer');
      await seedVenue(chain.id, 'Vračar');
      const owner = await seedUser(chain.id, 'CHAIN_OWNER', 'Milica', []);
      const agent = await loginAgent(owner.email);
      const res = await agent.get('/users/me');
      expect(res.body.venues).toEqual([]);
      expect(res.body).toMatchObject({ chainName: 'Pekara Primer' });
    });
  });

  describe('PATCH /users/:id', () => {
    it('CHAIN_OWNER replaces the full assignment set (authority over every venue)', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      const res = await agent
        .patch(`/users/${f.workerABC.id}`)
        .send({ venueIds: [f.venueA.id, f.venueC2.id] });
      expect(res.status).toBe(200);
      expect(venueIdsOf(res.body as StaffItem)).toEqual(
        [f.venueA.id, f.venueC2.id].sort(),
      );
      expect(await activeAssignments(f.workerABC.id)).toEqual(
        [f.venueA.id, f.venueC2.id].sort(),
      );
      expect(await auditCount('USER_UPDATE')).toBe(1);
    });

    it('VENUE_OWNER edits only venues under their authority — foreign assignments stay untouched', async () => {
      const f = await seedFixture();
      // Owner of C+C2 moves the worker from C to C2; A and B are not theirs to touch.
      const agent = await loginAgent(f.venueOwnerC.email);
      const res = await agent
        .patch(`/users/${f.workerABC.id}`)
        .send({ venueIds: [f.venueC2.id] });
      expect(res.status).toBe(200);
      expect(await activeAssignments(f.workerABC.id)).toEqual(
        [f.venueA.id, f.venueB.id, f.venueC2.id].sort(),
      );
    });

    it('is idempotent: sending the current set changes nothing and writes no audit row', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      const res = await agent
        .patch(`/users/${f.workerA.id}`)
        .send({ venueIds: [f.venueA.id] });
      expect(res.status).toBe(200);
      expect(await activeAssignments(f.workerA.id)).toEqual([f.venueA.id]);
      expect(await auditCount('USER_UPDATE')).toBe(0);
    });

    it('re-adding a previously removed venue works (soft-deleted assignment is replaced)', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      await agent.delete(`/users/${f.workerA.id}/venues`);
      expect(await activeAssignments(f.workerA.id)).toEqual([]);
      const res = await agent
        .patch(`/users/${f.workerA.id}`)
        .send({ venueIds: [f.venueA.id] });
      expect(res.status).toBe(200);
      expect(await activeAssignments(f.workerA.id)).toEqual([f.venueA.id]);
    });

    it('renames a worker without touching assignments — audited as USER_UPDATE', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      const res = await agent
        .patch(`/users/${f.workerABC.id}`)
        .send({ name: 'Ana Anić' });
      expect(res.status).toBe(200);
      expect((res.body as StaffItem).name).toBe('Ana Anić');
      expect(await activeAssignments(f.workerABC.id)).toEqual(
        [f.venueA.id, f.venueB.id, f.venueC.id].sort(),
      );
      expect(await auditCount('USER_UPDATE')).toBe(1);
    });

    it('VENUE_OWNER may rename an overlapping worker (agreed: managers fix typos)', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.venueOwnerC.email);
      const res = await agent
        .patch(`/users/${f.workerABC.id}`)
        .send({ name: 'Radnik ABC-novi' });
      expect(res.status).toBe(200);
      expect((res.body as StaffItem).name).toBe('Radnik ABC-novi');
    });

    it('name + venues update together in one call', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      const res = await agent
        .patch(`/users/${f.workerA.id}`)
        .send({ name: 'Preimenovani', venueIds: [f.venueB.id] });
      expect(res.status).toBe(200);
      expect((res.body as StaffItem).name).toBe('Preimenovani');
      expect(await activeAssignments(f.workerA.id)).toEqual([f.venueB.id]);
      expect(await auditCount('USER_UPDATE')).toBe(1);
    });

    it('an unchanged name is idempotent — no audit row', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      const res = await agent
        .patch(`/users/${f.workerA.id}`)
        .send({ name: 'Radnik A' });
      expect(res.status).toBe(200);
      expect(await auditCount('USER_UPDATE')).toBe(0);
    });

    it('rejects an empty body, an empty venue list, and malformed entries (400)', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      expect(
        (await agent.patch(`/users/${f.workerA.id}`).send({})).status,
      ).toBe(400);
      expect(
        (await agent.patch(`/users/${f.workerA.id}`).send({ venueIds: [] }))
          .status,
      ).toBe(400);
      expect(
        (
          await agent
            .patch(`/users/${f.workerA.id}`)
            .send({ venueIds: ['pekara-a'] })
        ).status,
      ).toBe(400);
    });

    it('IDOR: a foreign venue in the set → 403; another chain → 404', async () => {
      const f = await seedFixture();
      const otherChain = await seedChain('Kifla');
      const otherVenue = await seedVenue(otherChain.id, 'Kifla X');
      const otherWorker = await seedUser(
        otherChain.id,
        'VENUE_STAFF',
        'Tudji',
        [otherVenue.id],
      );

      // Venue owner of C against the A-only worker with a FOREIGN venue in the
      // set: same-chain accounts are visible (rotation), but venue B is not
      // theirs to grant → 403, never a silent partial write.
      const venueOwnerAgent = await loginAgent(f.venueOwnerC.email);
      expect(
        (
          await venueOwnerAgent
            .patch(`/users/${f.workerA.id}`)
            .send({ venueIds: [f.venueB.id] })
        ).status,
      ).toBe(403);

      // Chain owner of Hleb against a Kifla worker: cross-chain → invisible.
      const chainOwnerAgent = await loginAgent(f.chainOwner.email);
      expect(
        (
          await chainOwnerAgent
            .patch(`/users/${otherWorker.id}`)
            .send({ venueIds: [f.venueA.id] })
        ).status,
      ).toBe(404);
    });

    it('anti-escalation: a venue outside the actor authority → 403 ROLE_NOT_ASSIGNABLE', async () => {
      const f = await seedFixture();
      // Venue owner of C+C2 tries to assign venue B (same chain, not theirs).
      const agent = await loginAgent(f.venueOwnerC.email);
      const res = await agent
        .patch(`/users/${f.workerABC.id}`)
        .send({ venueIds: [f.venueC.id, f.venueB.id] });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ROLE_NOT_ASSIGNABLE');
      // Nothing changed.
      expect(await activeAssignments(f.workerABC.id)).toEqual(
        [f.venueA.id, f.venueB.id, f.venueC.id].sort(),
      );
    });

    it('anti-escalation: a chain owner reaching a venue of another chain → 403', async () => {
      const f = await seedFixture();
      const otherChain = await seedChain('Kifla');
      const otherVenue = await seedVenue(otherChain.id, 'Kifla X');
      const agent = await loginAgent(f.chainOwner.email);
      const res = await agent
        .patch(`/users/${f.workerA.id}`)
        .send({ venueIds: [otherVenue.id] });
      expect(res.status).toBe(403);
    });

    it('ADMIN cannot mix chains: venues must belong to the target user chain → 403', async () => {
      const f = await seedFixture();
      const otherChain = await seedChain('Kifla');
      const otherVenue = await seedVenue(otherChain.id, 'Kifla X');
      const admin = await seedUser(null, 'ADMIN', 'Admin');
      const agent = await loginAgent(admin.email);
      const res = await agent
        .patch(`/users/${f.workerA.id}`)
        .send({ venueIds: [f.venueA.id, otherVenue.id] });
      expect(res.status).toBe(403);
    });

    it('a chain-level target (CHAIN_OWNER) has no assignments to edit → 403', async () => {
      const f = await seedFixture();
      const secondOwner = await seedUser(
        f.chain.id,
        'CHAIN_OWNER',
        'Drugi Vlasnik',
      );
      const agent = await loginAgent(f.chainOwner.email);
      const res = await agent
        .patch(`/users/${secondOwner.id}`)
        .send({ venueIds: [f.venueA.id] });
      expect(res.status).toBe(403);
    });

    it('self ASSIGNMENTS are blocked → 403 ROLE_SELF_MANAGEMENT (no self-lockout)', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.venueOwnerC.email);
      const res = await agent
        .patch(`/users/${f.venueOwnerC.id}`)
        .send({ venueIds: [f.venueC.id] });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ROLE_SELF_MANAGEMENT');
      // ...even when smuggled next to harmless fields.
      const mixed = await agent
        .patch(`/users/${f.venueOwnerC.id}`)
        .send({ name: 'Novi Ja', venueIds: [f.venueC.id] });
      expect(mixed.status).toBe(403);
    });

    it('self NAME and AVATAR are editable — a chain owner and a venue owner fix their own profile', async () => {
      const f = await seedFixture();

      const ownerAgent = await loginAgent(f.chainOwner.email);
      const renamed = await ownerAgent
        .patch(`/users/${f.chainOwner.id}`)
        .send({ name: 'Vlasnik Lično' });
      expect(renamed.status).toBe(200);
      expect((renamed.body as StaffItem).name).toBe('Vlasnik Lično');

      const key = await uploadAvatar(ownerAgent, f.chainOwner.id);
      const withAvatar = await ownerAgent
        .patch(`/users/${f.chainOwner.id}`)
        .send({ avatarKey: key });
      expect(withAvatar.status).toBe(200);
      expect(
        (withAvatar.body as { avatarUrl: string | null }).avatarUrl,
      ).toBeTruthy();

      const venueOwnerAgent = await loginAgent(f.venueOwnerC.email);
      expect(
        (
          await venueOwnerAgent
            .patch(`/users/${f.venueOwnerC.id}`)
            .send({ name: 'Vlasnik C-novi' })
        ).status,
      ).toBe(200);
    });

    it('VENUE_STAFF gets 403; unauthenticated 401', async () => {
      const f = await seedFixture();
      const staffAgent = await loginAgent(f.workerA.email);
      expect(
        (
          await staffAgent
            .patch(`/users/${f.workerABC.id}`)
            .send({ venueIds: [f.venueA.id] })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/users/${f.workerABC.id}`)
            .send({ venueIds: [f.venueA.id] })
        ).status,
      ).toBe(401);
    });
  });

  describe('self-service me endpoints', () => {
    it('any staff role edits their own name via PATCH /users/me → 200; venueIds is not accepted', async () => {
      const chain = await seedChain('Pekara Primer');
      const venueA = await seedVenue(chain.id, 'Vračar');
      const worker = await seedUser(chain.id, 'VENUE_STAFF', 'Ana', [
        venueA.id,
      ]);
      const agent = await loginAgent(worker.email);

      expect(
        (await agent.patch('/users/me').send({ name: 'Ana N.' })).status,
      ).toBe(200);
      expect((await agent.get('/users/me')).body.name).toBe('Ana N.');
      // venueIds is not a field on the self schema → rejected as a bad request (400)
      expect(
        (await agent.patch('/users/me').send({ venueIds: [venueA.id] })).status,
      ).toBe(400);
    });

    it('a chain owner edits their own name via PATCH /users/me too (the self path is role-agnostic)', async () => {
      const chain = await seedChain('Pekara Primer');
      const owner = await seedUser(chain.id, 'CHAIN_OWNER', 'Milica', []);
      const agent = await loginAgent(owner.email);

      expect(
        (await agent.patch('/users/me').send({ name: 'Milica J.' })).status,
      ).toBe(200);
      expect((await agent.get('/users/me')).body.name).toBe('Milica J.');
    });

    it('PATCH /users/me cannot touch anyone else — there is no id to target (self only)', async () => {
      const chain = await seedChain('Pekara Primer');
      const venueA = await seedVenue(chain.id, 'Vračar');
      const worker = await seedUser(chain.id, 'VENUE_STAFF', 'Ana', [
        venueA.id,
      ]);
      const other = await seedUser(chain.id, 'VENUE_STAFF', 'Boban', [
        venueA.id,
      ]);
      const agent = await loginAgent(worker.email);
      await agent.patch('/users/me').send({ name: 'Changed' });
      // Boban is untouched
      const ownerAgent = await loginAgent(
        (await seedUser(chain.id, 'CHAIN_OWNER', 'M', [])).email,
      );
      const list = await ownerAgent.get('/users');
      expect(
        list.body.find((u: { id: string }) => u.id === other.id).name,
      ).toBe('Boban');
    });

    it('a worker gets a presigned self avatar-upload target → 201', async () => {
      const chain = await seedChain('Pekara Primer');
      const venueA = await seedVenue(chain.id, 'Vračar');
      const worker = await seedUser(chain.id, 'VENUE_STAFF', 'Ana', [
        venueA.id,
      ]);
      const agent = await loginAgent(worker.email);
      const res = await agent
        .post('/users/me/avatar-upload-url')
        .send({ contentType: 'image/png', ext: 'png' });
      expect(res.status).toBe(201);
    });

    it('the :id routes stay OWNER+ — a worker PATCHing another id is still 403 at the guard', async () => {
      const chain = await seedChain('Pekara Primer');
      const venueA = await seedVenue(chain.id, 'Vračar');
      const worker = await seedUser(chain.id, 'VENUE_STAFF', 'Ana', [
        venueA.id,
      ]);
      const other = await seedUser(chain.id, 'VENUE_STAFF', 'Boban', [
        venueA.id,
      ]);
      const agent = await loginAgent(worker.email);
      expect(
        (await agent.patch(`/users/${other.id}`).send({ name: 'Hack' })).status,
      ).toBe(403);
    });
  });

  describe('DELETE /users/:id/venues (offboard)', () => {
    it('CHAIN_OWNER offboards: all assignments soft-deleted, account survives, audit written', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      const res = await agent.delete(`/users/${f.workerABC.id}/venues`);
      expect(res.status).toBe(204);
      expect(await activeAssignments(f.workerABC.id)).toEqual([]);
      // The account row is NOT deleted.
      const [row] = await db
        .select({ deletedAt: users.deletedAt })
        .from(users)
        .where(eq(users.id, f.workerABC.id));
      expect(row?.deletedAt).toBeNull();
      expect(await auditCount('USER_OFFBOARD')).toBe(1);

      // Idempotent re-delivery: nothing more to remove, still 204, no new audit.
      expect(
        (await agent.delete(`/users/${f.workerABC.id}/venues`)).status,
      ).toBe(204);
      expect(await auditCount('USER_OFFBOARD')).toBe(1);
    });

    it('VENUE_OWNER offboards only from their own venues — A and B survive', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.venueOwnerC.email);
      const res = await agent.delete(`/users/${f.workerABC.id}/venues`);
      expect(res.status).toBe(204);
      expect(await activeAssignments(f.workerABC.id)).toEqual(
        [f.venueA.id, f.venueB.id].sort(),
      );
    });

    it('IDOR + guards: nothing-in-scope no-op 204, cross-chain 404, self 403, chain-owner target 403, staff 403, anon 401', async () => {
      const f = await seedFixture();
      const otherChain = await seedChain('Kifla');
      const otherVenue = await seedVenue(otherChain.id, 'Kifla X');
      const otherWorker = await seedUser(
        otherChain.id,
        'VENUE_STAFF',
        'Tudji',
        [otherVenue.id],
      );
      const secondOwner = await seedUser(
        f.chain.id,
        'CHAIN_OWNER',
        'Drugi Vlasnik',
      );

      const venueOwnerAgent = await loginAgent(f.venueOwnerC.email);
      // The A-only worker is visible (chain-wide), but none of their venues
      // are the actor's — nothing to remove, idempotent no-op.
      expect(
        (await venueOwnerAgent.delete(`/users/${f.workerA.id}/venues`)).status,
      ).toBe(204);
      expect(await activeAssignments(f.workerA.id)).toEqual([f.venueA.id]);
      expect(
        (await venueOwnerAgent.delete(`/users/${f.venueOwnerC.id}/venues`))
          .status,
      ).toBe(403);

      const chainOwnerAgent = await loginAgent(f.chainOwner.email);
      expect(
        (await chainOwnerAgent.delete(`/users/${otherWorker.id}/venues`))
          .status,
      ).toBe(404);
      expect(
        (await chainOwnerAgent.delete(`/users/${secondOwner.id}/venues`))
          .status,
      ).toBe(403);

      const staffAgent = await loginAgent(f.workerA.email);
      expect(
        (await staffAgent.delete(`/users/${f.workerABC.id}/venues`)).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer()).delete(
            `/users/${f.workerABC.id}/venues`,
          )
        ).status,
      ).toBe(401);
    });
  });
  describe('DELETE /users/:id (remove account from the chain)', () => {
    it('VENUE_OWNER deletes a worker employed ONLY at their venues — email freed for the next employer', async () => {
      const f = await seedFixture();
      const workerC = await seedUser(f.chain.id, 'VENUE_STAFF', 'Radnik C', [
        f.venueC.id,
      ]);
      const agent = await loginAgent(f.venueOwnerC.email);

      expect((await agent.delete(`/users/${workerC.id}`)).status).toBe(204);

      // Account soft-deleted, assignments gone, audit written.
      const [row] = await db
        .select({ deletedAt: users.deletedAt })
        .from(users)
        .where(eq(users.id, workerC.id));
      expect(row?.deletedAt).not.toBeNull();
      expect(await activeAssignments(workerC.id)).toEqual([]);
      expect(await auditCount('USER_DELETE')).toBe(1);
      // Gone from the list.
      const items = (await agent.get('/users')).body as StaffItem[];
      expect(byId(items, workerC.id)).toBeUndefined();

      // Worker rotation: the SAME email is immediately reusable elsewhere.
      const otherChain = await seedChain('Kifla');
      const otherVenue = await seedVenue(otherChain.id, 'Kifla X');
      const otherOwner = await seedUser(otherChain.id, 'CHAIN_OWNER', 'Gazda');
      const res = await (await loginAgent(otherOwner.email))
        .post('/users')
        .send({
          name: 'Radnik C',
          email: workerC.email,
          password: 'klopino-pass-1',
          role: 'VENUE_STAFF',
          venueIds: [otherVenue.id],
        });
      expect(res.status).toBe(201);
    });

    it('VENUE_OWNER cannot delete an account with assignments outside their authority → 403', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.venueOwnerC.email);
      const res = await agent.delete(`/users/${f.workerABC.id}`);
      expect(res.status).toBe(403);
      // Nothing changed.
      expect(await activeAssignments(f.workerABC.id)).toEqual(
        [f.venueA.id, f.venueB.id, f.venueC.id].sort(),
      );
    });

    it('an account with NO assignments is deletable only by CHAIN_OWNER', async () => {
      const f = await seedFixture();
      const idle = await seedUser(f.chain.id, 'VENUE_STAFF', 'Na Klupi');

      const venueOwnerAgent = await loginAgent(f.venueOwnerC.email);
      expect((await venueOwnerAgent.delete(`/users/${idle.id}`)).status).toBe(
        403,
      );

      const chainOwnerAgent = await loginAgent(f.chainOwner.email);
      expect((await chainOwnerAgent.delete(`/users/${idle.id}`)).status).toBe(
        204,
      );
      expect(await auditCount('USER_DELETE')).toBe(1);
    });

    it('CHAIN_OWNER deletes a multi-venue worker in one step (offboard + account)', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      expect((await agent.delete(`/users/${f.workerABC.id}`)).status).toBe(204);
      expect(await activeAssignments(f.workerABC.id)).toEqual([]);
      const [row] = await db
        .select({ deletedAt: users.deletedAt })
        .from(users)
        .where(eq(users.id, f.workerABC.id));
      expect(row?.deletedAt).not.toBeNull();
    });

    it('guards: self 403, chain-owner target 403, cross-chain 404, already-deleted 404, staff 403, anon 401', async () => {
      const f = await seedFixture();
      const otherChain = await seedChain('Kifla');
      const otherVenue = await seedVenue(otherChain.id, 'Kifla X');
      const otherWorker = await seedUser(
        otherChain.id,
        'VENUE_STAFF',
        'Tudji',
        [otherVenue.id],
      );
      const secondOwner = await seedUser(f.chain.id, 'CHAIN_OWNER', 'Drugi');

      const chainOwnerAgent = await loginAgent(f.chainOwner.email);
      expect(
        (await chainOwnerAgent.delete(`/users/${f.chainOwner.id}`)).status,
      ).toBe(403);
      expect(
        (await chainOwnerAgent.delete(`/users/${secondOwner.id}`)).status,
      ).toBe(403);
      expect(
        (await chainOwnerAgent.delete(`/users/${otherWorker.id}`)).status,
      ).toBe(404);

      expect(
        (await chainOwnerAgent.delete(`/users/${f.workerA.id}`)).status,
      ).toBe(204);
      expect(
        (await chainOwnerAgent.delete(`/users/${f.workerA.id}`)).status,
      ).toBe(404);

      const staffAgent = await loginAgent(f.workerABC.email);
      expect((await staffAgent.delete(`/users/${f.workerABC.id}`)).status).toBe(
        403,
      );
      expect(
        (await request(app.getHttpServer()).delete(`/users/${f.workerABC.id}`))
          .status,
      ).toBe(401);
    });
  });

  describe('POST /users — duplicate email codes (rotation UX)', () => {
    it('a clash INSIDE the actor chain says so — the person already exists, assign instead', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      const res = await agent.post('/users').send({
        name: 'Duplikat',
        email: f.workerA.email,
        password: 'klopino-pass-1',
        role: 'VENUE_STAFF',
        venueIds: [f.venueA.id],
      });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ONBOARDING_EMAIL_TAKEN_IN_CHAIN');
    });

    it('a clash in ANOTHER chain stays opaque — plain EMAIL_TAKEN', async () => {
      const f = await seedFixture();
      const otherChain = await seedChain('Kifla');
      const otherVenue = await seedVenue(otherChain.id, 'Kifla X');
      const otherWorker = await seedUser(
        otherChain.id,
        'VENUE_STAFF',
        'Tudji',
        [otherVenue.id],
      );

      const agent = await loginAgent(f.chainOwner.email);
      const res = await agent.post('/users').send({
        name: 'Duplikat',
        email: otherWorker.email,
        password: 'klopino-pass-1',
        role: 'VENUE_STAFF',
        venueIds: [f.venueA.id],
      });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ONBOARDING_EMAIL_TAKEN');
    });
  });
  describe('avatars (profile photos — no orphans, ever)', () => {
    it('set, replace, clear: every superseded object is deleted', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.venueOwnerC.email);
      const workerC = await seedUser(f.chain.id, 'VENUE_STAFF', 'Radnik C', [
        f.venueC.id,
      ]);

      // Set.
      const first = await uploadAvatar(agent, workerC.id);
      const set = await agent
        .patch(`/users/${workerC.id}`)
        .send({ avatarKey: first });
      expect(set.status).toBe(200);
      expect(
        (set.body as StaffItem & { avatarUrl: string | null }).avatarUrl,
      ).toBeTruthy();

      // Replace — the first object must be gone.
      const second = await uploadAvatar(agent, workerC.id);
      expect(
        (await agent.patch(`/users/${workerC.id}`).send({ avatarKey: second }))
          .status,
      ).toBe(200);
      expect(await storage.head(first)).toBeNull();
      expect(await storage.head(second)).not.toBeNull();

      // Clear — the second object must be gone too.
      const cleared = await agent
        .patch(`/users/${workerC.id}`)
        .send({ avatarKey: null });
      expect(cleared.status).toBe(200);
      expect(
        (cleared.body as { avatarUrl: string | null }).avatarUrl,
      ).toBeNull();
      expect(await storage.head(second)).toBeNull();
    });

    it('a key from a FOREIGN namespace is refused (403) and the victim object survives', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      const victimKey = `avatars/${f.workerABC.id}/victim.png`;
      storage.put(victimKey, pngHeader(300, 300), 'image/png');

      const res = await agent
        .patch(`/users/${f.workerA.id}`)
        .send({ avatarKey: victimKey });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('STORAGE_KEY_NOT_ALLOWED');
      expect(await storage.head(victimKey)).not.toBeNull();
    });

    it('an undersized image is rejected (422) and its object cleaned up', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      const key = await uploadAvatar(agent, f.workerA.id, 100, 100);

      const res = await agent
        .patch(`/users/${f.workerA.id}`)
        .send({ avatarKey: key });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('STORAGE_DIMENSIONS_INVALID');
      expect(await storage.head(key)).toBeNull();
    });

    it('upload-url authz: staff 403, cross-chain target 404', async () => {
      const f = await seedFixture();
      const otherChain = await seedChain('Kifla');
      const otherVenue = await seedVenue(otherChain.id, 'Kifla X');
      const otherWorker = await seedUser(
        otherChain.id,
        'VENUE_STAFF',
        'Tudji',
        [otherVenue.id],
      );

      const staffAgent = await loginAgent(f.workerABC.email);
      expect(
        (
          await staffAgent
            .post(`/users/${f.workerA.id}/avatar-upload-url`)
            .send({ contentType: 'image/png', ext: 'png' })
        ).status,
      ).toBe(403);

      const ownerAgent = await loginAgent(f.chainOwner.email);
      expect(
        (
          await ownerAgent
            .post(`/users/${otherWorker.id}/avatar-upload-url`)
            .send({ contentType: 'image/png', ext: 'png' })
        ).status,
      ).toBe(404);
    });

    it('deleting the account deletes its avatar object too', async () => {
      const f = await seedFixture();
      const agent = await loginAgent(f.chainOwner.email);
      const key = await uploadAvatar(agent, f.workerA.id);
      expect(
        (await agent.patch(`/users/${f.workerA.id}`).send({ avatarKey: key }))
          .status,
      ).toBe(200);

      expect((await agent.delete(`/users/${f.workerA.id}`)).status).toBe(204);
      expect(await storage.head(key)).toBeNull();
    });
  });
});
