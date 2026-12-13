import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  auditEvents,
  buyers,
  chains,
  passwordResetTokens,
  userVenues,
  users,
  venues,
} from '@so/db/schema';
import argon2 from 'argon2';
import { desc, eq } from 'drizzle-orm';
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
import { buyerValues } from './fixtures';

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

/** Value of a named cookie from a set-cookie header array (same as auth specs). */
function cookieValue(cookies: string[], name: string): string {
  const entry = cookies.find((c) => c.startsWith(`${name}=`));
  if (!entry) throw new Error(`no ${name} cookie`);
  const value = entry.split(';')[0]?.split('=')[1];
  if (value === undefined) throw new Error(`malformed ${name} cookie`);
  return value;
}

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Admin staff: platform-team list + invite-mint + resend + offboard (e2e, DB)',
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
        'refresh_tokens',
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

    async function seedAdmin(
      opts: {
        name?: string;
        email?: string;
        invitePending?: boolean;
        createdAt?: Date;
      } = {},
    ) {
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [admin] = await db
        .insert(users)
        .values({
          email: opts.email ?? `admin${seq++}@x.test`,
          passwordHash,
          name: opts.name ?? `Admin ${seq}`,
          role: 'ADMIN',
          chainId: null,
          passwordSetAt: opts.invitePending ? null : new Date(),
          ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
        })
        .returning();
      if (!admin) throw new Error('admin');
      return {
        id: admin.id,
        email: admin.email,
        token: tokens.signAccess({ sub: admin.id, kind: 'USER' }),
      };
    }

    async function seedChainStaff(role: 'CHAIN_OWNER' | 'VENUE_STAFF') {
      const pib = `85${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: `Lanac ${seq}`, pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [u] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `staff${seq++}@x.test`,
          passwordHash,
          name: 'U',
          role,
        })
        .returning();
      if (!u) throw new Error('user');
      if (role === 'VENUE_STAFF') {
        const vpib = `86${String(seq++).padStart(6, '0')}`;
        const [venue] = await db
          .insert(venues)
          .values({
            chainId: chain.id,
            name: 'V',
            type: 'BAKERY',
            address: 'A',
            lat: 44,
            lng: 20,
            pib: vpib,
            status: 'ACTIVE',
          })
          .returning();
        if (!venue) throw new Error('venue');
        await db.insert(userVenues).values({ userId: u.id, venueId: venue.id });
      }
      return {
        id: u.id,
        token: tokens.signAccess({ sub: u.id, kind: 'USER' }),
      };
    }

    async function seedBuyerToken() {
      const [b] = await db
        .insert(buyers)
        .values(
          buyerValues({ phone: `+38160${String(seq++).padStart(7, '0')}` }),
        )
        .returning();
      if (!b) throw new Error('buyer');
      return tokens.signAccess({ sub: b.id, kind: 'BUYER' });
    }

    function noSecrets(body: unknown): void {
      const json = JSON.stringify(body);
      expect(json).not.toContain('passwordHash');
      expect(json).not.toContain('password_hash');
      expect(json).not.toContain('passwordSetAt');
      expect(json).not.toContain('password_set_at');
    }

    // ---- GET /admin/staff ----

    it('GET: lists ONLY platform admins (name-sorted) with isSelf + invitePending, never chain staff or secrets', async () => {
      const me = await seedAdmin({ name: 'Milica Jović' });
      const other = await seedAdmin({ name: 'Marko Kovač' });
      const pending = await seedAdmin({
        name: 'Sofija Ristić',
        invitePending: true,
      });
      await seedChainStaff('CHAIN_OWNER'); // must NOT appear
      const res = await request(app.getHttpServer())
        .get('/admin/staff')
        .set('authorization', `Bearer ${me.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(3);
      expect(res.body.items).toHaveLength(3);
      // v2 envelope: pill counts + the default page echo.
      expect(res.body.inviteCounts).toEqual({ active: 2, pending: 1 });
      expect(res.body.page).toBe(1);
      expect(res.body.pageSize).toBe(12);
      expect(res.body.items.map((i: { name: string }) => i.name)).toEqual([
        'Marko Kovač',
        'Milica Jović',
        'Sofija Ristić',
      ]);
      const byId = new Map(
        (
          res.body.items as {
            id: string;
            isSelf: boolean;
            invitePending: boolean;
          }[]
        ).map((i) => [i.id, i]),
      );
      expect(byId.get(me.id)).toMatchObject({
        isSelf: true,
        invitePending: false,
      });
      expect(byId.get(other.id)).toMatchObject({
        isSelf: false,
        invitePending: false,
      });
      expect(byId.get(pending.id)).toMatchObject({
        isSelf: false,
        invitePending: true,
      });
      expect(byId.get(me.id)).toHaveProperty('email');
      expect(byId.get(me.id)).toHaveProperty('createdAt');
      noSecrets(res.body);
    });

    it('GET: excludes soft-deleted admins', async () => {
      const me = await seedAdmin();
      const gone = await seedAdmin({ name: 'Bivši Admin' });
      await db
        .update(users)
        .set({ deletedAt: new Date() })
        .where(eq(users.id, gone.id));
      const res = await request(app.getHttpServer())
        .get('/admin/staff')
        .set('authorization', `Bearer ${me.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.items[0].id).toBe(me.id);
    });

    // ---- GET /admin/staff — q/invite/sort/pagination ----

    it('GET: q filters by a name fragment (case-insensitive) and by an email fragment', async () => {
      const me = await seedAdmin({ name: 'Milica Jović' });
      await seedAdmin({
        name: 'Marko Kovač',
        email: 'marko.kovac@klopino.test',
      });
      const byName = await request(app.getHttpServer())
        .get('/admin/staff')
        .query({ q: 'jovi' })
        .set('authorization', `Bearer ${me.token}`);
      expect(byName.status).toBe(200);
      expect(byName.body.total).toBe(1);
      expect(byName.body.items.map((i: { name: string }) => i.name)).toEqual([
        'Milica Jović',
      ]);

      const byEmail = await request(app.getHttpServer())
        .get('/admin/staff')
        .query({ q: 'marko.kovac' })
        .set('authorization', `Bearer ${me.token}`);
      expect(byEmail.status).toBe(200);
      expect(byEmail.body.total).toBe(1);
      expect(byEmail.body.items.map((i: { name: string }) => i.name)).toEqual([
        'Marko Kovač',
      ]);
    });

    it('GET: LIKE wildcards in q match literally — "%%%" finds nothing instead of everything', async () => {
      const me = await seedAdmin({ name: 'Milica Jović' });
      await seedAdmin({ name: 'Marko Kovač' });
      const res = await request(app.getHttpServer())
        .get('/admin/staff')
        .query({ q: '%%%' })
        .set('authorization', `Bearer ${me.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(0);
      expect(res.body.items).toEqual([]);
      expect(res.body.inviteCounts).toEqual({ active: 0, pending: 0 });
    });

    it('GET: invite filter narrows the rows both ways; inviteCounts stay scoped to q, NEVER to the filter', async () => {
      const me = await seedAdmin({ name: 'Ana Aktivna' });
      await seedAdmin({ name: 'Ana Pozvana', invitePending: true });
      await seedAdmin({ name: 'Boris Bez' });

      const pending = await request(app.getHttpServer())
        .get('/admin/staff')
        .query({ q: 'ana', invite: 'pending' })
        .set('authorization', `Bearer ${me.token}`);
      expect(pending.status).toBe(200);
      expect(pending.body.total).toBe(1);
      expect(pending.body.items.map((i: { name: string }) => i.name)).toEqual([
        'Ana Pozvana',
      ]);
      // Counts honour q (Boris is out) but ignore the invite filter — the
      // pills always show the whole active/pending picture.
      expect(pending.body.inviteCounts).toEqual({ active: 1, pending: 1 });

      const active = await request(app.getHttpServer())
        .get('/admin/staff')
        .query({ q: 'ana', invite: 'active' })
        .set('authorization', `Bearer ${me.token}`);
      expect(active.status).toBe(200);
      expect(active.body.total).toBe(1);
      expect(active.body.items.map((i: { name: string }) => i.name)).toEqual([
        'Ana Aktivna',
      ]);
      expect(active.body.inviteCounts).toEqual({ active: 1, pending: 1 });
    });

    it('GET: paginates with the id tiebreak — seed 3, pageSize 2 → 2 + 1, total 3 on both pages', async () => {
      const me = await seedAdmin({ name: 'Ana Adamov' });
      await seedAdmin({ name: 'Boris Babić' });
      await seedAdmin({ name: 'Vera Vasić' });

      const page1 = await request(app.getHttpServer())
        .get('/admin/staff')
        .query({ pageSize: 2 })
        .set('authorization', `Bearer ${me.token}`);
      expect(page1.status).toBe(200);
      expect(page1.body.total).toBe(3);
      expect(page1.body.page).toBe(1);
      expect(page1.body.pageSize).toBe(2);
      expect(page1.body.items.map((i: { name: string }) => i.name)).toEqual([
        'Ana Adamov',
        'Boris Babić',
      ]);

      const page2 = await request(app.getHttpServer())
        .get('/admin/staff')
        .query({ pageSize: 2, page: 2 })
        .set('authorization', `Bearer ${me.token}`);
      expect(page2.status).toBe(200);
      expect(page2.body.total).toBe(3);
      expect(page2.body.page).toBe(2);
      expect(page2.body.items.map((i: { name: string }) => i.name)).toEqual([
        'Vera Vasić',
      ]);
    });

    it('GET: sorts name asc by default and by createdAt desc on request', async () => {
      const me = await seedAdmin({
        name: 'Vera Vasić',
        createdAt: new Date('2026-03-05T10:00:00Z'),
      });
      await seedAdmin({
        name: 'Ana Adamov',
        createdAt: new Date('2026-02-01T10:00:00Z'),
      });
      await seedAdmin({
        name: 'Boris Babić',
        createdAt: new Date('2026-01-10T10:00:00Z'),
      });

      const byName = await request(app.getHttpServer())
        .get('/admin/staff')
        .set('authorization', `Bearer ${me.token}`);
      expect(byName.body.items.map((i: { name: string }) => i.name)).toEqual([
        'Ana Adamov',
        'Boris Babić',
        'Vera Vasić',
      ]);

      const byCreated = await request(app.getHttpServer())
        .get('/admin/staff')
        .query({ sort: 'createdAt', desc: 'true' })
        .set('authorization', `Bearer ${me.token}`);
      expect(byCreated.body.items.map((i: { name: string }) => i.name)).toEqual(
        ['Vera Vasić', 'Ana Adamov', 'Boris Babić'],
      );
    });

    it('GET: 400 on a malformed query (unknown invite value / oversized q)', async () => {
      const me = await seedAdmin();
      await request(app.getHttpServer())
        .get('/admin/staff')
        .query({ invite: 'expired' })
        .set('authorization', `Bearer ${me.token}`)
        .expect(400);
      await request(app.getHttpServer())
        .get('/admin/staff')
        .query({ q: 'x'.repeat(201) })
        .set('authorization', `Bearer ${me.token}`)
        .expect(400);
    });

    // ---- POST /admin/staff (invite-mint) ----

    it('POST: mints an invited ADMIN (unusable password) — cannot log in before completing the invite token, can after', async () => {
      const admin = await seedAdmin();
      const newEmail = `novi${seq++}@x.test`;
      const res = await request(app.getHttpServer())
        .post('/admin/staff')
        .set('authorization', `Bearer ${admin.token}`)
        .send({ name: 'Sofija Ristić', email: newEmail });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        name: 'Sofija Ristić',
        email: newEmail,
        invitePending: true,
        isSelf: false,
      });
      noSecrets(res.body);

      const [row] = await db
        .select()
        .from(users)
        .where(eq(users.email, newEmail));
      expect(row?.role).toBe('ADMIN');
      expect(row?.chainId).toBeNull();
      expect(row?.passwordSetAt).toBeNull();

      // Audit: the existing staff-creation action, recorded in the same tx.
      const [audit] = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, row?.id ?? ''));
      expect(audit).toMatchObject({
        action: 'USER_CREATE',
        actorUserId: admin.id,
        targetType: 'user',
      });

      // Invite email with the set-password link was sent — the platform-team
      // variant (no chain / partner-panel framing).
      const token = email.tokenFor(newEmail);
      expect(token).toBeDefined();
      const invite = email.sent.find((m) => m.to === newEmail);
      // Bilingual (language unknown): sr subject first, en after the slash.
      expect(invite?.subject).toBe(
        'Dobro došli u Klopino — postavite lozinku / Welcome to Klopino — set your password',
      );
      expect(invite?.text).not.toContain('lanac');
      expect(invite?.text).not.toContain('partnerski panel');

      // Pre-completion: no password can log in (the stored hash is unusable).
      const early = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: newEmail, password: 'anything-at-all-1' });
      expect(early.status).toBe(401);

      // Complete the invite through the existing endpoint → login works.
      const complete = await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, newPassword: 'admin-pass-123' });
      expect(complete.status).toBe(204);
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: newEmail, password: 'admin-pass-123' });
      expect(login.status).toBe(204);

      // The list now shows the new admin as active (invite completed).
      const list = await request(app.getHttpServer())
        .get('/admin/staff')
        .set('authorization', `Bearer ${admin.token}`);
      const item = (
        list.body.items as { email: string; invitePending: boolean }[]
      ).find((i) => i.email === newEmail);
      expect(item?.invitePending).toBe(false);
    });

    it('POST: 409 EMAIL_TAKEN on a live-email clash', async () => {
      const admin = await seedAdmin();
      const res = await request(app.getHttpServer())
        .post('/admin/staff')
        .set('authorization', `Bearer ${admin.token}`)
        .send({ name: 'Dupli Nalog', email: admin.email });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ONBOARDING_EMAIL_TAKEN');
    });

    it('POST: 409 EMAIL_TAKEN when the email was inserted directly (DB unique backstop path)', async () => {
      const admin = await seedAdmin();
      const taken = `zauzet${seq++}@x.test`;
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      await db.insert(users).values({
        email: taken,
        passwordHash,
        name: 'Postojeći Nalog',
        role: 'ADMIN',
        chainId: null,
      });
      const res = await request(app.getHttpServer())
        .post('/admin/staff')
        .set('authorization', `Bearer ${admin.token}`)
        .send({ name: 'Dupli Nalog', email: taken });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ONBOARDING_EMAIL_TAKEN');
      // Exactly one row with that email survives — no half-created duplicate.
      const rows = await db.select().from(users).where(eq(users.email, taken));
      expect(rows).toHaveLength(1);
    });

    it('POST: 400 on a malformed body (blank name / bad email)', async () => {
      const admin = await seedAdmin();
      const bad = await request(app.getHttpServer())
        .post('/admin/staff')
        .set('authorization', `Bearer ${admin.token}`)
        .send({ name: '', email: 'not-an-email' });
      expect(bad.status).toBe(400);
    });

    // ---- POST /admin/staff/:id/resend-invite ----

    it('resend-invite: re-mails while invitePending, 409 STAFF_ALREADY_ACTIVE once the password is set', async () => {
      const admin = await seedAdmin();
      const pending = await seedAdmin({ invitePending: true });
      email.reset();
      const res = await request(app.getHttpServer())
        .post(`/admin/staff/${pending.id}/resend-invite`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(201);
      expect(email.tokenFor(pending.email)).toBeDefined();

      // Audited against the TARGET user with the admin-surface action (the
      // chain-owner surface keeps CHAIN_INVITE_RESENT).
      const [audit] = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, pending.id))
        .orderBy(desc(auditEvents.createdAt));
      expect(audit).toMatchObject({
        action: 'ADMIN_INVITE_RESENT',
        actorUserId: admin.id,
        targetType: 'user',
      });

      // Once active, resend is refused — a reset is the right tool then.
      await db
        .update(users)
        .set({ passwordSetAt: new Date() })
        .where(eq(users.id, pending.id));
      const refused = await request(app.getHttpServer())
        .post(`/admin/staff/${pending.id}/resend-invite`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe('STAFF_ALREADY_ACTIVE');
    });

    it('resend-invite: 404 for a non-ADMIN target (venue staff id) and for an unknown id', async () => {
      const admin = await seedAdmin();
      const staff = await seedChainStaff('VENUE_STAFF');
      const wrongRole = await request(app.getHttpServer())
        .post(`/admin/staff/${staff.id}/resend-invite`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(wrongRole.status).toBe(404);
      const unknown = await request(app.getHttpServer())
        .post('/admin/staff/018f9a1e-0000-7000-8000-00000000dead/resend-invite')
        .set('authorization', `Bearer ${admin.token}`);
      expect(unknown.status).toBe(404);
    });

    // ---- DELETE /admin/staff/:id (offboard) ----

    it('DELETE: soft-deletes the target admin — audited, absent from the list, login dead', async () => {
      const admin = await seedAdmin();
      const target = await seedAdmin({ name: 'Marko Kovač' });
      const res = await request(app.getHttpServer())
        .delete(`/admin/staff/${target.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(204);

      const [row] = await db
        .select()
        .from(users)
        .where(eq(users.id, target.id));
      expect(row?.deletedAt).not.toBeNull();

      const [audit] = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, target.id));
      expect(audit).toMatchObject({
        action: 'USER_DELETE',
        actorUserId: admin.id,
        targetType: 'user',
      });

      const list = await request(app.getHttpServer())
        .get('/admin/staff')
        .set('authorization', `Bearer ${admin.token}`);
      expect(list.body.total).toBe(1);
      expect(list.body.items[0].id).toBe(admin.id);

      // The soft-deleted account cannot log in (partial-unique frees the email).
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: target.email, password: 'pw' });
      expect(login.status).toBe(401);

      // ...and the offboarded admin's live access token dies with the row.
      const dead = await request(app.getHttpServer())
        .get('/admin/staff')
        .set('authorization', `Bearer ${target.token}`);
      expect(dead.status).toBe(401);
    });

    it('DELETE: offboard revokes the refresh-token family — rotating a pre-offboard refresh token is 401', async () => {
      const admin = await seedAdmin();
      const target = await seedAdmin({ name: 'Marko Kovač' });
      // Live session BEFORE the offboard.
      const loggedIn = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: target.email, password: 'pw' });
      expect(loggedIn.status).toBe(204);
      const oldRefresh = cookieValue(
        loggedIn.headers['set-cookie'] as unknown as string[],
        'refresh_token',
      );

      await request(app.getHttpServer())
        .delete(`/admin/staff/${target.id}`)
        .set('authorization', `Bearer ${admin.token}`)
        .expect(204);

      // The refresh family died in the offboard tx — rotation is refused.
      const rotated = await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Cookie', `refresh_token=${oldRefresh}`)
        .send({});
      expect(rotated.status).toBe(401);
    });

    it('DELETE: offboard kills the open invite link — redeeming it is the standard invalid-token failure', async () => {
      const admin = await seedAdmin();
      const pending = await seedAdmin({ invitePending: true });
      email.reset();
      await request(app.getHttpServer())
        .post(`/admin/staff/${pending.id}/resend-invite`)
        .set('authorization', `Bearer ${admin.token}`)
        .expect(201);
      const token = email.tokenFor(pending.email);
      expect(token).toBeDefined();

      await request(app.getHttpServer())
        .delete(`/admin/staff/${pending.id}`)
        .set('authorization', `Bearer ${admin.token}`)
        .expect(204);

      // The invite link dies with the account — indistinguishable from any
      // other invalid token (no oracle for "this account existed").
      const redeem = await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, newPassword: 'admin-pass-123' });
      expect(redeem.status).toBe(400);
      expect(redeem.body.code).toBe('AUTH_RESET_INVALID');

      // Open tokens were consumed in the offboard tx itself.
      const rows = await db
        .select()
        .from(passwordResetTokens)
        .where(eq(passwordResetTokens.userId, pending.id));
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.consumedAt !== null)).toBe(true);
    });

    it('DELETE: 409 STAFF_SELF_OFFBOARD on the caller-s own row', async () => {
      const admin = await seedAdmin();
      const res = await request(app.getHttpServer())
        .delete(`/admin/staff/${admin.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('STAFF_SELF_OFFBOARD');
      const [row] = await db.select().from(users).where(eq(users.id, admin.id));
      expect(row?.deletedAt).toBeNull();
    });

    it('DELETE: 404 for a non-ADMIN target (venue staff id) — the admin surface never touches chain staff', async () => {
      const admin = await seedAdmin();
      const staff = await seedChainStaff('VENUE_STAFF');
      const res = await request(app.getHttpServer())
        .delete(`/admin/staff/${staff.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(404);
      const [row] = await db.select().from(users).where(eq(users.id, staff.id));
      expect(row?.deletedAt).toBeNull();
    });

    it('DELETE: idempotent-ish repeat — the second offboard 404s (already gone), state stays consistent', async () => {
      const admin = await seedAdmin();
      const target = await seedAdmin();
      await request(app.getHttpServer())
        .delete(`/admin/staff/${target.id}`)
        .set('authorization', `Bearer ${admin.token}`)
        .expect(204);
      const again = await request(app.getHttpServer())
        .delete(`/admin/staff/${target.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(again.status).toBe(404);
    });

    // ---- authz (401/403) across the surface ----

    it('authz: 401 without a token; 403 for CHAIN_OWNER and BUYER on every route', async () => {
      const target = await seedAdmin({ invitePending: true });
      const owner = await seedChainStaff('CHAIN_OWNER');
      const buyerToken = await seedBuyerToken();
      const server = app.getHttpServer();

      await request(server).get('/admin/staff').expect(401);
      await request(server)
        .post('/admin/staff')
        .send({ name: 'X', email: 'x@x.test' })
        .expect(401);
      await request(server)
        .post(`/admin/staff/${target.id}/resend-invite`)
        .expect(401);
      await request(server).delete(`/admin/staff/${target.id}`).expect(401);

      for (const token of [owner.token, buyerToken]) {
        await request(server)
          .get('/admin/staff')
          .set('authorization', `Bearer ${token}`)
          .expect(403);
        await request(server)
          .post('/admin/staff')
          .set('authorization', `Bearer ${token}`)
          .send({ name: 'X', email: `x${seq++}@x.test` })
          .expect(403);
        await request(server)
          .post(`/admin/staff/${target.id}/resend-invite`)
          .set('authorization', `Bearer ${token}`)
          .expect(403);
        await request(server)
          .delete(`/admin/staff/${target.id}`)
          .set('authorization', `Bearer ${token}`)
          .expect(403);
      }

      // Nothing leaked through the refused attempts.
      const [row] = await db
        .select()
        .from(users)
        .where(eq(users.id, target.id));
      expect(row?.deletedAt).toBeNull();
    });
  },
);
