import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  auditEvents,
  buyers,
  chainPricing,
  chains,
  userVenues,
  users,
  venues,
} from '@so/db/schema';
import { buyerValues } from './fixtures';
import { notDeleted } from '@so/db/soft-delete';
import type { StaffRole } from '@so/domain';
import argon2 from 'argon2';
import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import {
  EMAIL_PROVIDER,
  type EmailMessage,
  type EmailProvider,
} from './../src/infra/email/email.types';

/** Captures every email the app sends so a test can read the invite token. */
class CapturingEmail implements EmailProvider {
  sent: EmailMessage[] = [];
  async send(msg: EmailMessage): Promise<void> {
    this.sent.push(msg);
  }
  reset(): void {
    this.sent = [];
  }
  /** The set-password token embedded in the last email to `to`, or undefined. */
  tokenFor(to: string): string | undefined {
    const msg = [...this.sent].reverse().find((m) => m.to === to);
    const body = `${msg?.text ?? ''} ${msg?.html ?? ''}`;
    return body.match(/token=([A-Za-z0-9_-]+)/)?.[1];
  }
}

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Onboarding: chain+first-owner (invite flow) + anti-escalation user-create (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;
    let tokens: TokenService;
    const email = new CapturingEmail();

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
        .overrideProvider(EMAIL_PROVIDER)
        .useValue(email)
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
      email.reset();
      await truncateTestTables(db, [
        'chains',
        'chain_pricing',
        'password_reset_tokens',
        'venues',
        'users',
        'buyers',
        'daily_offers',
        'reservations',
        'reservation_events',
        'billing_items',
        'strikes',
        'disputes',
        'audit_events',
        'user_venues',
      ]);
    });

    let seq = 0;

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
      return {
        id: admin.id,
        token: tokens.signAccess({ sub: admin.id, kind: 'USER' }),
      };
    }

    async function seedChain() {
      const pib = `85${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'C', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
      return chain;
    }

    async function seedVenue(chainId: string) {
      const pib = `86${String(seq++).padStart(6, '0')}`;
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
          status: 'ACTIVE',
        })
        .returning();
      if (!venue) throw new Error('venue');
      return venue;
    }

    async function seedStaff(
      role: StaffRole,
      chainId: string | null,
      venueIds: string[] = [],
    ) {
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [u] = await db
        .insert(users)
        .values({
          chainId,
          email: `u${seq++}@x.test`,
          passwordHash,
          name: 'U',
          role,
        })
        .returning();
      if (!u) throw new Error('user');
      for (const venueId of venueIds) {
        await db.insert(userVenues).values({ userId: u.id, venueId });
      }
      return {
        id: u.id,
        token: tokens.signAccess({ sub: u.id, kind: 'USER' }),
      };
    }

    async function seedBuyerToken() {
      // A buyer subject — the token kind is BUYER, so it's a buyer principal.
      const [b] = await db
        .insert(buyers)
        .values(
          buyerValues({ phone: `+38160${String(seq++).padStart(7, '0')}` }),
        )
        .returning();
      if (!b) throw new Error('buyer');
      return tokens.signAccess({ sub: b.id, kind: 'BUYER' });
    }

    function userBody(role: StaffRole, venueIds: string[] = []) {
      return {
        email: `new${seq++}@x.test`,
        name: 'New',
        role,
        venueIds,
        password: 'password-123',
      };
    }

    function noPasswordHash(body: unknown): void {
      expect(JSON.stringify(body)).not.toContain('passwordHash');
      expect(JSON.stringify(body)).not.toContain('password_hash');
    }

    // ---- chain + first owner atomically (invite flow) ----

    it('invite: create → 201, invite email sent, owner CANNOT log in before completing the token, CAN after', async () => {
      const admin = await seedAdminToken();
      const pib = '12345678';
      const ownerEmail = `owner${seq++}@x.test`;
      const res = await request(app.getHttpServer())
        .post('/admin/chains')
        .set('authorization', `Bearer ${admin.token}`)
        .send({
          name: 'Pekara Lanac',
          pib,
          registrationNumber: '21345678',
          bagFee: 90,
          monthlyFeePerVenue: 1500,
          firstOwner: {
            email: ownerEmail,
            name: 'Prvi Vlasnik',
          },
        });
      expect(res.status).toBe(201);
      expect(res.body.chain.pib).toBe(pib);
      expect(res.body.chain.bagFee).toBe(90);
      expect(res.body.owner.role).toBe('CHAIN_OWNER');
      expect(res.body.owner.chainId).toBe(res.body.chain.id);
      expect(res.body.owner.passwordSetAt).toBeNull();
      noPasswordHash(res.body);

      // Both rows exist.
      const chainRows = await db
        .select()
        .from(chains)
        .where(eq(chains.pib, pib));
      expect(chainRows.length).toBe(1);
      const ownerRows = await db
        .select()
        .from(users)
        .where(eq(users.email, ownerEmail));
      expect(ownerRows.length).toBe(1);
      expect(ownerRows[0]?.role).toBe('CHAIN_OWNER');
      expect(ownerRows[0]?.passwordSetAt).toBeNull();

      // The initial pricing row exists (effective-dated pricing history).
      const chainId = chainRows[0]?.id ?? '';
      const pricingRows = await db
        .select()
        .from(chainPricing)
        .where(eq(chainPricing.chainId, chainId));
      expect(pricingRows).toHaveLength(1);
      expect(pricingRows[0]?.bagFee).toBe(90);
      expect(pricingRows[0]?.monthlyFeePerVenue).toBe(1500);

      // Invite email with a set-password link was sent (sr copy, sender).
      const token = email.tokenFor(ownerEmail);
      expect(token).toBeDefined();

      // Pre-invite: no password can log in (the stored hash is unusable).
      const early = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: ownerEmail, password: 'anything-at-all-1' });
      expect(early.status).toBe(401);

      // Complete the invite through the existing completion endpoint.
      const complete = await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, newPassword: 'owner-pass-123' });
      expect(complete.status).toBe(204);

      // passwordSetAt now recorded → the owner counts as ACTIVE.
      const [ownerAfter] = await db
        .select({ passwordSetAt: users.passwordSetAt })
        .from(users)
        .where(eq(users.email, ownerEmail));
      expect(ownerAfter?.passwordSetAt).not.toBeNull();

      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: ownerEmail, password: 'owner-pass-123' });
      expect(loginRes.status).toBe(204);
      expect(loginRes.headers['set-cookie']).toBeDefined();
    });

    it('resend-invite: re-issues the invite while passwordSetAt is NULL (audited), 409 OWNER_ALREADY_ACTIVE afterwards', async () => {
      const admin = await seedAdminToken();
      const ownerEmail = `owner${seq++}@x.test`;
      const create = await request(app.getHttpServer())
        .post('/admin/chains')
        .set('authorization', `Bearer ${admin.token}`)
        .send({
          name: 'Poziv Lanac',
          pib: '32100000',
          registrationNumber: '21000032',
          bagFee: 80,
          monthlyFeePerVenue: 1200,
          firstOwner: { email: ownerEmail, name: 'Vlasnik' },
        });
      expect(create.status).toBe(201);
      const chainId = create.body.chain.id as string;
      email.reset();

      const resend = await request(app.getHttpServer())
        .post(`/admin/chains/${chainId}/resend-invite`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(resend.status).toBe(201);
      const token = email.tokenFor(ownerEmail);
      expect(token).toBeDefined();

      const audits = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, 'CHAIN_INVITE_RESENT'),
            eq(auditEvents.targetId, chainId),
          ),
        );
      expect(audits).toHaveLength(1);
      expect(audits[0]?.actorUserId).toBe(admin.id);

      // Only the LATEST link works (supersede rule) — completing it
      // activates the owner…
      const complete = await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, newPassword: 'owner-pass-456' });
      expect(complete.status).toBe(204);

      // …and a further resend-invite is refused: the owner is active.
      const refused = await request(app.getHttpServer())
        .post(`/admin/chains/${chainId}/resend-invite`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe('OWNER_ALREADY_ACTIVE');
    });

    it('send-password-reset: works for an ACTIVE owner regardless of passwordSetAt (audited)', async () => {
      const admin = await seedAdminToken();
      const chain = await seedChain();
      const owner = await seedStaff('CHAIN_OWNER', chain.id);
      const [ownerRow] = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, owner.id));
      const ownerEmail = ownerRow?.email ?? '';
      email.reset();

      const res = await request(app.getHttpServer())
        .post(`/admin/chains/${chain.id}/send-password-reset`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(res.status).toBe(201);
      const token = email.tokenFor(ownerEmail);
      expect(token).toBeDefined();

      const audits = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, 'CHAIN_OWNER_RESET_SENT'),
            eq(auditEvents.targetId, chain.id),
          ),
        );
      expect(audits).toHaveLength(1);

      // The link is a normal reset: completing it changes the password.
      const complete = await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, newPassword: 'new-owner-pass-9' });
      expect(complete.status).toBe(204);
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: ownerEmail, password: 'new-owner-pass-9' });
      expect(login.status).toBe(204);
    });

    it('invite endpoints authz: CHAIN_OWNER → 403, BUYER → 403, no token → 401; 404 on unknown chain', async () => {
      const admin = await seedAdminToken();
      const chain = await seedChain();
      const owner = await seedStaff('CHAIN_OWNER', chain.id);
      const buyerToken = await seedBuyerToken();
      for (const path of [
        `/admin/chains/${chain.id}/resend-invite`,
        `/admin/chains/${chain.id}/send-password-reset`,
      ]) {
        const ownerRes = await request(app.getHttpServer())
          .post(path)
          .set('authorization', `Bearer ${owner.token}`)
          .send({});
        expect(ownerRes.status).toBe(403);
        const buyerRes = await request(app.getHttpServer())
          .post(path)
          .set('authorization', `Bearer ${buyerToken}`)
          .send({});
        expect(buyerRes.status).toBe(403);
        const anonRes = await request(app.getHttpServer()).post(path).send({});
        expect(anonRes.status).toBe(401);
      }
      const missing = await request(app.getHttpServer())
        .post(
          '/admin/chains/00000000-0000-7000-8000-0000000000ff/resend-invite',
        )
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(missing.status).toBe(404);
    });

    it('atomicity: owner email already taken → 4xx AND no orphan chain created', async () => {
      const admin = await seedAdminToken();
      // A live user already owns this email.
      await seedStaff('ADMIN', null);
      const existingEmail = (
        await db.select({ email: users.email }).from(users)
      ).find((u) => u.email.startsWith('u'))?.email;
      if (!existingEmail) throw new Error('expected a seeded user email');

      const pib = '99999999';
      const res = await request(app.getHttpServer())
        .post('/admin/chains')
        .set('authorization', `Bearer ${admin.token}`)
        .send({
          name: 'Orphan?',
          pib,
          registrationNumber: '21999999',
          bagFee: 80,
          monthlyFeePerVenue: 1200,
          firstOwner: {
            email: existingEmail,
            name: 'Dup',
          },
        });
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      // NO orphan chain: the pib must not exist.
      const chainRows = await db
        .select()
        .from(chains)
        .where(eq(chains.pib, pib));
      expect(chainRows.length).toBe(0);
    });

    it('duplicate PIB → 409 ONBOARDING_PIB_TAKEN', async () => {
      const admin = await seedAdminToken();
      const chain = await seedChain();
      const res = await request(app.getHttpServer())
        .post('/admin/chains')
        .set('authorization', `Bearer ${admin.token}`)
        .send({
          name: 'Dup PIB',
          pib: chain.pib,
          registrationNumber: '20000000',
          bagFee: 80,
          monthlyFeePerVenue: 1200,
          firstOwner: {
            email: `o${seq++}@x.test`,
            name: 'O',
          },
        });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ONBOARDING_PIB_TAKEN');
    });

    it('authz: CHAIN_OWNER → 403, BUYER → 403, no token → 401', async () => {
      const chain = await seedChain();
      const owner = await seedStaff('CHAIN_OWNER', chain.id);
      const buyerToken = await seedBuyerToken();
      const body = {
        name: 'X',
        pib: '70000000',
        registrationNumber: '20000001',
        bagFee: 80,
        monthlyFeePerVenue: 1200,
        firstOwner: {
          email: `o${seq++}@x.test`,
          name: 'O',
        },
      };
      const ownerRes = await request(app.getHttpServer())
        .post('/admin/chains')
        .set('authorization', `Bearer ${owner.token}`)
        .send(body);
      expect(ownerRes.status).toBe(403);

      const buyerRes = await request(app.getHttpServer())
        .post('/admin/chains')
        .set('authorization', `Bearer ${buyerToken}`)
        .send(body);
      expect(buyerRes.status).toBe(403);

      const anonRes = await request(app.getHttpServer())
        .post('/admin/chains')
        .send(body);
      expect(anonRes.status).toBe(401);
    });

    it('persists the trial triple chosen at creation (fixed-date mode)', async () => {
      const admin = await seedAdminToken();
      const res = await request(app.getHttpServer())
        .post('/admin/chains')
        .set('authorization', `Bearer ${admin.token}`)
        .send({
          name: 'Trial Lanac',
          pib: '40000001',
          registrationNumber: '25000001',
          bagFee: 80,
          monthlyFeePerVenue: 1200,
          trialDays: 0,
          // ACTIVATION here (not the FIRST_PUBLISH default) so this field is
          // actually exercised — the refine only constrains trialDays.
          trialStartMode: 'ACTIVATION',
          trialUntil: '2027-01-01T00:00:00.000Z',
          firstOwner: {
            email: `trial-fixed${seq++}@x.test`,
            name: 'Vlasnik',
          },
        });
      expect(res.status).toBe(201);
      const chainId = res.body.chain.id as string;

      const detail = await request(app.getHttpServer())
        .get(`/admin/chains/${chainId}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(detail.status).toBe(200);
      expect(detail.body.trial.trialDays).toBe(0);
      expect(detail.body.trial.trialStartMode).toBe('ACTIVATION');
      expect(new Date(detail.body.trial.trialUntil).toISOString()).toBe(
        '2027-01-01T00:00:00.000Z',
      );
    });

    it('defaults to 30/FIRST_PUBLISH/null when the trial fields are omitted', async () => {
      const admin = await seedAdminToken();
      const res = await request(app.getHttpServer())
        .post('/admin/chains')
        .set('authorization', `Bearer ${admin.token}`)
        .send({
          name: 'Default Trial Lanac',
          pib: '40000002',
          registrationNumber: '25000002',
          bagFee: 80,
          monthlyFeePerVenue: 1200,
          firstOwner: {
            email: `trial-default${seq++}@x.test`,
            name: 'Vlasnik',
          },
        });
      expect(res.status).toBe(201);
      const chainId = res.body.chain.id as string;

      const detail = await request(app.getHttpServer())
        .get(`/admin/chains/${chainId}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(detail.status).toBe(200);
      expect(detail.body.trial).toEqual({
        trialDays: 30,
        trialStartMode: 'FIRST_PUBLISH',
        trialUntil: null,
      });
    });

    // ---- anti-escalation user-create ----

    it('CHAIN_OWNER mints VENUE_OWNER + VENUE_STAFF in own chain → 201 (+user_venues)', async () => {
      const chain = await seedChain();
      const venue = await seedVenue(chain.id);
      const owner = await seedStaff('CHAIN_OWNER', chain.id);

      for (const role of ['VENUE_OWNER', 'VENUE_STAFF'] as const) {
        const res = await request(app.getHttpServer())
          .post('/users')
          .set('authorization', `Bearer ${owner.token}`)
          .send(userBody(role, [venue.id]));
        expect(res.status).toBe(201);
        expect(res.body.role).toBe(role);
        expect(res.body.chainId).toBe(chain.id);
        noPasswordHash(res.body);

        const assignments = await db
          .select()
          .from(userVenues)
          .where(
            and(eq(userVenues.userId, res.body.id), notDeleted(userVenues)),
          );
        expect(assignments.map((a) => a.venueId)).toEqual([venue.id]);
      }
    });

    it('CHAIN_OWNER mints another CHAIN_OWNER in own chain → 201', async () => {
      const chain = await seedChain();
      const owner = await seedStaff('CHAIN_OWNER', chain.id);
      const res = await request(app.getHttpServer())
        .post('/users')
        .set('authorization', `Bearer ${owner.token}`)
        .send(userBody('CHAIN_OWNER'));
      expect(res.status).toBe(201);
      expect(res.body.role).toBe('CHAIN_OWNER');
      expect(res.body.chainId).toBe(chain.id);
      noPasswordHash(res.body);
    });

    it('CHAIN_OWNER → ADMIN target → 403 ROLE_NOT_ASSIGNABLE (no user row created)', async () => {
      const chain = await seedChain();
      const owner = await seedStaff('CHAIN_OWNER', chain.id);
      const body = userBody('ADMIN');
      const res = await request(app.getHttpServer())
        .post('/users')
        .set('authorization', `Bearer ${owner.token}`)
        .send(body);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ROLE_NOT_ASSIGNABLE');
      // The refusal must precede any insert — no user row for the attempted email.
      const created = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, body.email));
      expect(created.length).toBe(0);
    });

    it('CHAIN_OWNER → MIXED venueIds (one own-chain + one other-chain) → 403 (fail-closed)', async () => {
      const chainA = await seedChain();
      const chainB = await seedChain();
      const venueA = await seedVenue(chainA.id);
      const venueB = await seedVenue(chainB.id);
      const ownerA = await seedStaff('CHAIN_OWNER', chainA.id);
      const body = userBody('VENUE_STAFF', [venueA.id, venueB.id]);
      const res = await request(app.getHttpServer())
        .post('/users')
        .set('authorization', `Bearer ${ownerA.token}`)
        .send(body);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ROLE_NOT_ASSIGNABLE');
      // Fail-closed: a single foreign venue in the set blocks the whole request,
      // and nothing is inserted.
      const created = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, body.email));
      expect(created.length).toBe(0);
    });

    it('CHAIN_OWNER → venue in ANOTHER chain → 403', async () => {
      const chainA = await seedChain();
      const chainB = await seedChain();
      const venueB = await seedVenue(chainB.id);
      const ownerA = await seedStaff('CHAIN_OWNER', chainA.id);
      const res = await request(app.getHttpServer())
        .post('/users')
        .set('authorization', `Bearer ${ownerA.token}`)
        .send(userBody('VENUE_STAFF', [venueB.id]));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ROLE_NOT_ASSIGNABLE');
      // No leaked passwordHash anywhere.
      noPasswordHash(res.body);
    });

    it('VENUE_OWNER mints VENUE_STAFF on its OWN venue → 201; on a venue it does not own → 403', async () => {
      const chain = await seedChain();
      const ownVenue = await seedVenue(chain.id);
      const otherVenue = await seedVenue(chain.id);
      const venueOwner = await seedStaff('VENUE_OWNER', chain.id, [
        ownVenue.id,
      ]);

      const okRes = await request(app.getHttpServer())
        .post('/users')
        .set('authorization', `Bearer ${venueOwner.token}`)
        .send(userBody('VENUE_STAFF', [ownVenue.id]));
      expect(okRes.status).toBe(201);
      expect(okRes.body.role).toBe('VENUE_STAFF');
      noPasswordHash(okRes.body);

      const denyRes = await request(app.getHttpServer())
        .post('/users')
        .set('authorization', `Bearer ${venueOwner.token}`)
        .send(userBody('VENUE_STAFF', [otherVenue.id]));
      expect(denyRes.status).toBe(403);
      expect(denyRes.body.code).toBe('ROLE_NOT_ASSIGNABLE');
    });

    it('VENUE_OWNER → CHAIN_OWNER target → 403', async () => {
      const chain = await seedChain();
      const venue = await seedVenue(chain.id);
      const venueOwner = await seedStaff('VENUE_OWNER', chain.id, [venue.id]);
      const res = await request(app.getHttpServer())
        .post('/users')
        .set('authorization', `Bearer ${venueOwner.token}`)
        .send(userBody('CHAIN_OWNER'));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ROLE_NOT_ASSIGNABLE');
    });

    it('VENUE_STAFF → anything → 403', async () => {
      const chain = await seedChain();
      const venue = await seedVenue(chain.id);
      const staff = await seedStaff('VENUE_STAFF', chain.id, [venue.id]);
      const res = await request(app.getHttpServer())
        .post('/users')
        .set('authorization', `Bearer ${staff.token}`)
        .send(userBody('VENUE_STAFF', [venue.id]));
      expect(res.status).toBe(403);
    });

    it('BUYER token → 403; no token → 401', async () => {
      const chain = await seedChain();
      const venue = await seedVenue(chain.id);
      const buyerToken = await seedBuyerToken();
      const buyerRes = await request(app.getHttpServer())
        .post('/users')
        .set('authorization', `Bearer ${buyerToken}`)
        .send(userBody('VENUE_STAFF', [venue.id]));
      expect(buyerRes.status).toBe(403);

      const anonRes = await request(app.getHttpServer())
        .post('/users')
        .send(userBody('VENUE_STAFF', [venue.id]));
      expect(anonRes.status).toBe(401);
    });

    it('ADMIN mints another ADMIN (chainId null) → 201', async () => {
      const admin = await seedAdminToken();
      const res = await request(app.getHttpServer())
        .post('/users')
        .set('authorization', `Bearer ${admin.token}`)
        .send(userBody('ADMIN'));
      expect(res.status).toBe(201);
      expect(res.body.role).toBe('ADMIN');
      expect(res.body.chainId).toBeNull();
      noPasswordHash(res.body);
    });
  },
);
