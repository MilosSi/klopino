import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import argon2 from 'argon2';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  buyers,
  chains,
  passwordResetTokens,
  refreshTokens,
  users,
} from '@so/db/schema';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import { TokenService } from './../src/auth/token.service';
import { buyerValues } from './fixtures';
import {
  EMAIL_PROVIDER,
  type EmailMessage,
  type EmailProvider,
} from './../src/infra/email/email.types';

function first<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (!row) throw new Error(`expected a ${what}`);
  return row;
}

/** Captures every email the app sends so a test can read the reset link/token. */
class CapturingEmail implements EmailProvider {
  sent: EmailMessage[] = [];
  async send(msg: EmailMessage): Promise<void> {
    this.sent.push(msg);
  }
  reset(): void {
    this.sent = [];
  }
  /** The reset token embedded in the last email to `to`, or undefined. */
  tokenFor(to: string): string | undefined {
    const msg = [...this.sent].reverse().find((m) => m.to === to);
    const body = `${msg?.text ?? ''} ${msg?.html ?? ''}`;
    return body.match(/token=([A-Za-z0-9_-]+)/)?.[1];
  }
}

interface ThrottlerRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

function cookieValue(cookies: string[], name: string): string {
  const entry = cookies.find((c) => c.startsWith(`${name}=`));
  if (!entry) throw new Error(`no ${name} cookie`);
  const pair = entry.split(';')[0];
  if (!pair) throw new Error(`malformed ${name} cookie`);
  const value = pair.split('=')[1];
  if (value === undefined) throw new Error(`malformed ${name} cookie value`);
  return value;
}

const runTag = String(Date.now()).slice(-7);
let counter = 0;
const uniq = (): string => `${runTag}${counter++}`;
const nextEmail = (): string => `reset-${uniq()}@test.local`;
const nextPib = (): string =>
  `${runTag}${counter++}`.slice(-9).padStart(9, '0');

const sha256 = (raw: string): string =>
  createHash('sha256').update(raw).digest('hex');

const PASSWORD = 'pw-correct-01';
const NEW_PASSWORD = 'pw-brand-new-02';

// Needs Postgres + migrations: runs under `pnpm test:db` (RUN_DB_TESTS=1, the CI db job).
describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Password recovery (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let tokens: TokenService;
    let db: DbClient;
    const email = new CapturingEmail();

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(EMAIL_PROVIDER)
        .useValue(email)
        // Disable IP throttling (covered by throttler.e2e-spec); this suite asserts
        // the per-email DB rate limit, which is independent of the throttler.
        .overrideProvider(ThrottlerStorage)
        .useValue({
          async increment(): Promise<ThrottlerRecord> {
            return {
              totalHits: 0,
              timeToExpire: 0,
              isBlocked: false,
              timeToBlockExpire: 0,
            };
          },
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

    afterAll(async () => {
      await app.close();
    });

    beforeEach(async () => {
      email.reset();
      await truncateTestTables(db, [
        'chains',
        'users',
        'user_venues',
        'venues',
        'password_reset_tokens',
        'refresh_tokens',
        'buyers',
      ]);
    });

    async function seedOwner(): Promise<{ userId: string; email: string }> {
      const chain = first(
        await db
          .insert(chains)
          .values({
            name: 'Reset Chain',
            pib: nextPib(),
            registrationNumber: nextPib(),
          })
          .returning(),
        'chain',
      );
      const addr = nextEmail();
      const passwordHash = await argon2.hash(PASSWORD, {
        type: argon2.argon2id,
      });
      const user = first(
        await db
          .insert(users)
          .values({
            chainId: chain.id,
            email: addr,
            passwordHash,
            name: 'Reset Owner',
            role: 'CHAIN_OWNER',
          })
          .returning(),
        'user',
      );
      return { userId: user.id, email: addr };
    }

    const forgot = (addr: string): request.Test =>
      request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: addr });

    const reset = (token: string, newPassword: string): request.Test =>
      request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, newPassword });

    const login = (addr: string, password: string): request.Test =>
      request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: addr, password });

    // ---- forgot-password ----

    it('forgot for an existing email → 204, one token row, one email with a token link', async () => {
      const { userId, email: addr } = await seedOwner();

      const res = await forgot(addr);
      expect(res.status).toBe(204);

      const rows = await db
        .select()
        .from(passwordResetTokens)
        .where(eq(passwordResetTokens.userId, userId));
      expect(rows.length).toBe(1);

      expect(email.sent.length).toBe(1);
      expect(email.sent[0]?.to).toBe(addr);
      const token = email.tokenFor(addr);
      expect(token).toBeTruthy();
      // The stored hash is the SHA-256 of the mailed raw token (raw never stored).
      expect(rows[0]?.tokenHash).toBe(sha256(token ?? ''));
    });

    it('forgot for an UNKNOWN email → 204, no token row, no email (anti-enumeration)', async () => {
      const res = await forgot('nobody@test.local');
      expect(res.status).toBe(204);

      const rows = await db.select().from(passwordResetTokens);
      expect(rows.length).toBe(0);
      expect(email.sent.length).toBe(0);
    });

    it('forgot past the per-email cap → still a neutral 204, but the email is suppressed (no enumeration oracle)', async () => {
      const { userId, email: addr } = await seedOwner();
      // Default PASSWORD_RESET_REQUEST_LIMIT = 5: five succeed (each mails a link).
      for (let i = 0; i < 5; i++) {
        const ok = await forgot(addr);
        expect(ok.status).toBe(204);
      }
      // The sixth is rate-limited INTERNALLY but MUST look identical to a normal
      // 204 (and to the unknown-email path) — only the email send is suppressed.
      // A 429-vs-204 flip would leak that the account exists.
      const capped = await forgot(addr);
      expect(capped.status).toBe(204);
      expect(capped.body).toEqual({});

      // Exactly five mails + five token rows: the sixth produced neither.
      expect(email.sent.length).toBe(5);
      const rows = await db
        .select()
        .from(passwordResetTokens)
        .where(eq(passwordResetTokens.userId, userId));
      expect(rows.length).toBe(5);
    });

    // ---- reset-password ----

    it('reset with a valid token → 204; new password logs in, old fails, sessions revoked, token consumed', async () => {
      const { userId, email: addr } = await seedOwner();

      // Establish a live session first, to prove reset revokes it.
      const loggedIn = await login(addr, PASSWORD);
      expect(loggedIn.status).toBe(204);
      const oldRefresh = cookieValue(
        loggedIn.headers['set-cookie'] as unknown as string[],
        'refresh_token',
      );

      await forgot(addr);
      const token = email.tokenFor(addr);
      expect(token).toBeTruthy();

      const done = await reset(token ?? '', NEW_PASSWORD);
      expect(done.status).toBe(204);

      // New password works; old password is rejected.
      expect((await login(addr, NEW_PASSWORD)).status).toBe(204);
      expect((await login(addr, PASSWORD)).status).toBe(401);

      // Token row consumed.
      const [row] = await db
        .select()
        .from(passwordResetTokens)
        .where(eq(passwordResetTokens.userId, userId));
      expect(row?.consumedAt).not.toBeNull();

      // The pre-reset session is revoked → its refresh token no longer rotates.
      const refreshAfter = await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Cookie', `refresh_token=${oldRefresh}`)
        .send({});
      expect(refreshAfter.status).toBe(401);
    });

    it('reset with an EXPIRED token → 400 AUTH_RESET_INVALID', async () => {
      const { userId } = await seedOwner();
      const raw = 'expired-raw-token-aaaaaaaaaaaaaaaaaaaa';
      await db.insert(passwordResetTokens).values({
        userId,
        tokenHash: sha256(raw),
        expiresAt: new Date(Date.now() - 1000),
      });
      const res = await reset(raw, NEW_PASSWORD);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('AUTH_RESET_INVALID');
    });

    it('reset with an already-CONSUMED token → 400 AUTH_RESET_INVALID', async () => {
      const { userId } = await seedOwner();
      const raw = 'consumed-raw-token-bbbbbbbbbbbbbbbbbbbb';
      await db.insert(passwordResetTokens).values({
        userId,
        tokenHash: sha256(raw),
        expiresAt: new Date(Date.now() + 3_600_000),
        consumedAt: new Date(),
      });
      const res = await reset(raw, NEW_PASSWORD);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('AUTH_RESET_INVALID');
    });

    it('reset with an UNKNOWN token → 400 AUTH_RESET_INVALID', async () => {
      await seedOwner();
      const res = await reset(
        'totally-unknown-token-cccccccccccccc',
        NEW_PASSWORD,
      );
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('AUTH_RESET_INVALID');
    });

    it('reset reuse: the same valid token twice → second is 400 AUTH_RESET_INVALID', async () => {
      const { email: addr } = await seedOwner();
      await forgot(addr);
      const token = email.tokenFor(addr);
      expect(token).toBeTruthy();

      expect((await reset(token ?? '', NEW_PASSWORD)).status).toBe(204);
      const second = await reset(token ?? '', 'pw-third-attempt-3');
      expect(second.status).toBe(400);
      expect(second.body.code).toBe('AUTH_RESET_INVALID');
    });

    // ---- change-password (authenticated) ----

    it('change-password (authenticated) → 204; new password logs in, old fails, current session kept', async () => {
      const { email: addr } = await seedOwner();
      const agent = request.agent(app.getHttpServer());
      expect(
        (
          await agent
            .post('/auth/login')
            .send({ email: addr, password: PASSWORD })
        ).status,
      ).toBe(204);

      const changed = await agent
        .post('/auth/change-password')
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
      expect(changed.status).toBe(204);

      // New password authenticates; the old one no longer does.
      expect((await login(addr, NEW_PASSWORD)).status).toBe(204);
      expect((await login(addr, PASSWORD)).status).toBe(401);

      // The current (cookie) session is preserved — it can still reach a protected route.
      expect((await agent.get('/venues')).status).toBe(200);

      // Only the changer's sessions are touched (revoke-others affects this user only).
      const live = await db
        .select()
        .from(refreshTokens)
        .where(
          and(isNull(refreshTokens.revokedAt), isNotNull(refreshTokens.id)),
        );
      expect(live.length).toBeGreaterThan(0);
    });

    it('change-password with a WRONG current password → 401 AUTH_INVALID_CREDENTIALS', async () => {
      const { email: addr } = await seedOwner();
      const agent = request.agent(app.getHttpServer());
      await agent.post('/auth/login').send({ email: addr, password: PASSWORD });

      const res = await agent
        .post('/auth/change-password')
        .send({ currentPassword: 'pw-wrong-xx', newPassword: NEW_PASSWORD });
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('AUTH_INVALID_CREDENTIALS');
    });

    it('change-password with a buyer token → 403 (staff-only route), never a 500', async () => {
      const [buyer] = await db
        .insert(buyers)
        .values(buyerValues({ phone: '+381601119999' }))
        .returning();
      if (!buyer) throw new Error('buyer');
      const res = await request(app.getHttpServer())
        .post('/auth/change-password')
        .set(
          'Authorization',
          `Bearer ${tokens.signAccess({ sub: buyer.id, kind: 'BUYER' })}`,
        )
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
      expect(res.status).toBe(403);
    });

    it('change-password without a session → 401', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/change-password')
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
      expect(res.status).toBe(401);
    });
  },
);
