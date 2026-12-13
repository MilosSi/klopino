import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import argon2 from 'argon2';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  buyers,
  chains,
  refreshTokens,
  userVenues,
  users,
  venues,
} from '@so/db/schema';
import { and, eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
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

/** Captures the verification token from the mail BuyerAuthService dispatches. */
class CapturingEmail implements EmailProvider {
  tokens = new Map<string, string>();
  /** Last full message per recipient — for mail-language assertions. */
  last = new Map<string, EmailMessage>();
  /** Simulates an SMTP outage. */
  down = false;
  async send(msg: EmailMessage): Promise<void> {
    if (this.down) throw new Error('smtp unavailable');
    this.last.set(msg.to, msg);
    const body = `${msg.text ?? ''} ${msg.html ?? ''}`;
    const token = body.match(/verify-email\?token=([^\s"<]+)/)?.[1];
    if (token) this.tokens.set(msg.to, token);
    const reset = body.match(/reset-password\?token=([^\s"<]+)/)?.[1];
    if (reset) this.resetTokens.set(msg.to, reset);
  }
  resetTokens = new Map<string, string>();
}

const BUYER_PASSWORD = 'buyer-Str0ng-pw';
let buyerSeq = 0;
const nextBuyerEmail = (): string => `buyer-${runTag}-${buyerSeq++}@test.local`;
const registerBody = (email: string) => ({
  name: 'Kupac Testni',
  email,
  password: BUYER_PASSWORD,
  confirmPassword: BUYER_PASSWORD,
  phone: '+381601234567',
});

/** The shape the ThrottlerGuard reads back from storage (not re-exported by the package root). */
interface ThrottlerRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

/** Pull the raw `name=value` for a Set-Cookie entry (no flags). */
function cookieValue(cookies: string[], name: string): string {
  const entry = cookies.find((c) => c.startsWith(`${name}=`));
  if (!entry) throw new Error(`no ${name} cookie`);
  const pair = entry.split(';')[0];
  if (!pair) throw new Error(`malformed ${name} cookie`);
  const value = pair.split('=')[1];
  if (value === undefined) throw new Error(`malformed ${name} cookie value`);
  return value;
}

// Collision-resistant across runs and re-runs over a dirty DB.
const runTag = String(Date.now()).slice(-7);
let counter = 0;
const uniq = (): string => `${runTag}${counter++}`;
const nextEmail = (): string => `owner-${uniq()}@test.local`;
const nextPib = (): string =>
  `${runTag}${counter++}`.slice(-9).padStart(9, '0');

const PASSWORD = 'pw-correct';

// Needs Postgres + migrations: runs under `pnpm test:db` (RUN_DB_TESTS=1, the CI db job).
describe.skipIf(!process.env.RUN_DB_TESTS)('Auth (e2e, DB)', () => {
  let app: NestExpressApplication;
  let db: DbClient;
  const email = new CapturingEmail();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EMAIL_PROVIDER)
      .useValue(email)
      // Disable throttling here (covered by throttler.e2e-spec). This suite makes
      // many login calls from one IP and would otherwise flake on the
      // per-route @Throttle caps (login 5/60s). Overriding the
      // ThrottlerGuard / APP_GUARD does not take effect for a useClass APP_GUARD
      // registration, so we replace the storage the guard reads instead: a stub
      // that always reports zero hits → the guard never blocks.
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
    await truncateTestTables(db, [
      'chains',
      'users',
      'user_venues',
      'venues',
      'buyers',
      'buyer_auth_tokens',
      'refresh_tokens',
      'strikes',
    ]);
  });

  async function seedChainWithOwner(): Promise<{
    chainId: string;
    venueId: string;
    email: string;
  }> {
    const chain = first(
      await db
        .insert(chains)
        .values({
          name: 'Auth Chain',
          pib: nextPib(),
          registrationNumber: nextPib(),
        })
        .returning(),
      'chain',
    );
    const email = nextEmail();
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    await db.insert(users).values({
      chainId: chain.id,
      email,
      passwordHash,
      name: 'Test Owner',
      role: 'CHAIN_OWNER',
    });
    const venue = first(
      await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'Auth Venue',
          type: 'BAKERY',
          address: 'Testna 1',
          lat: 44.8,
          lng: 20.4,
          pib: nextPib(),
        })
        .returning(),
      'venue',
    );
    return { chainId: chain.id, venueId: venue.id, email };
  }

  function login(email: string, password = PASSWORD): request.Test {
    return request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password });
  }

  it('staff login → cookies → protected route → logout revokes refresh', async () => {
    const { email } = await seedChainWithOwner();
    const agent = request.agent(app.getHttpServer());

    const loggedIn = await agent
      .post('/auth/login')
      .send({ email, password: PASSWORD });
    expect(loggedIn.status).toBe(204);
    expect(loggedIn.headers['set-cookie']).toBeDefined();

    const list = await agent.get('/venues');
    expect(list.status).toBe(200);

    const refreshed = await agent.post('/auth/refresh').send({});
    expect(refreshed.status).toBe(201);

    const loggedOut = await agent.post('/auth/logout').send({});
    expect(loggedOut.status).toBe(204);

    const afterLogout = await agent.post('/auth/refresh').send({});
    expect(afterLogout.status).toBe(401);
  });

  it('refresh reuse detection revokes the family', async () => {
    const { email } = await seedChainWithOwner();
    const res = await login(email);
    expect(res.status).toBe(204);
    const cookies = res.headers['set-cookie'] as unknown as string[];
    const oldRefresh = cookieValue(cookies, 'refresh_token');

    const rotated = await request(app.getHttpServer())
      .post('/auth/refresh')
      .set('Cookie', `refresh_token=${oldRefresh}`)
      .send({});
    expect(rotated.status).toBe(201);

    // Replaying the consumed token = reuse → the whole family is revoked.
    const replay = await request(app.getHttpServer())
      .post('/auth/refresh')
      .set('Cookie', `refresh_token=${oldRefresh}`)
      .send({});
    expect(replay.status).toBe(401);
  });

  it('issuing a refresh token prunes the subject’s dead rows (expired/revoked), keeps live', async () => {
    const { email } = await seedChainWithOwner();
    const owner = first(
      await db.select().from(users).where(eq(users.email, email)),
      'owner',
    );

    // Seed one expired and one revoked row for this subject (both dead) plus one
    // live row for a DIFFERENT subject (must survive — prune is per-subject).
    const otherId = '018f9a1e-0000-7000-8000-0000000000ff';
    await db.insert(refreshTokens).values([
      {
        subjectKind: 'USER',
        subjectId: owner.id,
        tokenHash: 'dead-expired',
        familyId: '018f9a1e-0000-7000-8000-000000000001',
        expiresAt: new Date(Date.now() - 1000),
      },
      {
        subjectKind: 'USER',
        subjectId: owner.id,
        tokenHash: 'dead-revoked',
        familyId: '018f9a1e-0000-7000-8000-000000000002',
        expiresAt: new Date(Date.now() + 86_400_000),
        revokedAt: new Date(),
      },
      {
        subjectKind: 'USER',
        subjectId: otherId,
        tokenHash: 'other-live',
        familyId: '018f9a1e-0000-7000-8000-000000000003',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    ]);

    // Login issues a fresh token for `owner` → prune fires for that subject.
    const res = await login(email);
    expect(res.status).toBe(204);

    const mine = await db
      .select()
      .from(refreshTokens)
      .where(
        and(
          eq(refreshTokens.subjectKind, 'USER'),
          eq(refreshTokens.subjectId, owner.id),
        ),
      );
    // Both dead rows pruned; only the freshly-issued live row remains.
    expect(mine.length).toBe(1);
    expect(mine[0]?.tokenHash).not.toBe('dead-expired');
    expect(mine[0]?.tokenHash).not.toBe('dead-revoked');

    // The other subject's live row is untouched.
    const other = await db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.subjectId, otherId));
    expect(other.length).toBe(1);
  });

  describe('rememberMe', () => {
    const refreshCookie = (res: request.Response): string | undefined =>
      ([] as string[])
        .concat(res.headers['set-cookie'] ?? [])
        .find((c) => c.startsWith('refresh_token='));

    it('login without rememberMe → session refresh cookie (no Max-Age/Expires)', async () => {
      const { email } = await seedChainWithOwner();
      const res = await login(email);
      expect(res.status).toBe(204);
      const cookie = refreshCookie(res);
      expect(cookie).toBeDefined();
      expect(cookie).not.toMatch(/Max-Age=/i);
      expect(cookie).not.toMatch(/Expires=/i);
    });

    it('login with rememberMe: true → refresh cookie with Max-Age = staff TTL', async () => {
      const { email } = await seedChainWithOwner();
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: PASSWORD, rememberMe: true });
      expect(res.status).toBe(204);
      const cookie = refreshCookie(res);
      expect(cookie).toMatch(/Max-Age=604800/i); // 7 days (REFRESH_TTL_STAFF_DAYS default)
      // The access cookie stays session-scoped even when the refresh cookie is
      // remembered — a maxAge-on-access mistake would leave a stale access
      // token surviving a browser restart, silently widening the trust window.
      const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
      const access = cookies.find((c) => c.startsWith('access_token='));
      expect(access).toBeDefined();
      expect(access).not.toMatch(/Max-Age=|Expires=/i);
    });

    it('rotation PRESERVES the remembered lifetime', async () => {
      const { email } = await seedChainWithOwner();
      const agent = request.agent(app.getHttpServer());
      await agent
        .post('/auth/login')
        .send({ email, password: PASSWORD, rememberMe: true })
        .expect(204);
      const rotated = await agent.post('/auth/refresh').send({}).expect(201);
      expect(refreshCookie(rotated)).toMatch(/Max-Age=604800/i);
    });

    it('rotation of a non-remembered session stays session-scoped', async () => {
      const { email } = await seedChainWithOwner();
      const agent = request.agent(app.getHttpServer());
      await agent
        .post('/auth/login')
        .send({ email, password: PASSWORD })
        .expect(204);
      const rotated = await agent.post('/auth/refresh').send({}).expect(201);
      expect(refreshCookie(rotated)).not.toMatch(/Max-Age=/i);
    });
  });

  it('one account per mailbox: casing and stray spaces do not create a second account or break login', async () => {
    const local = nextBuyerEmail();
    const mixed = `  ${local.toUpperCase()} `;
    const registered = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send(registerBody(mixed));
    expect(registered.status).toBe(201);

    const login = await request(app.getHttpServer())
      .post('/auth/buyer/login')
      .send({ email: local, password: BUYER_PASSWORD });
    expect(login.status).toBe(201);

    const duplicate = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send(registerBody(local));
    expect(duplicate.status).toBe(409);
  });

  // An SMTP outage must neither strand a half-created account nor reveal,
  // through a different status, which emails have accounts.
  describe('when email delivery is down', () => {
    beforeEach(() => {
      email.down = true;
    });
    afterEach(() => {
      email.down = false;
    });

    it('register still succeeds and logs in; the buyer can resend later', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/buyer/register')
        .send(registerBody(nextBuyerEmail()));
      expect(res.status).toBe(201);
      expect(res.body.accessToken).toBeTruthy();
    });

    it('buyer forgot-password and resend-verification answer 204 for known and unknown emails alike', async () => {
      email.down = false;
      const known = nextBuyerEmail();
      await request(app.getHttpServer())
        .post('/auth/buyer/register')
        .send(registerBody(known));
      email.down = true;
      for (const path of [
        '/auth/buyer/forgot-password',
        '/auth/buyer/resend-verification',
      ]) {
        for (const address of [known, nextBuyerEmail()]) {
          const res = await request(app.getHttpServer())
            .post(path)
            .send({ email: address });
          expect({ path, status: res.status }).toEqual({ path, status: 204 });
        }
      }
    });

    it('staff forgot-password answers 204 for known and unknown emails alike', async () => {
      const { email: known } = await seedChainWithOwner();
      for (const address of [known, nextEmail()]) {
        const res = await request(app.getHttpServer())
          .post('/auth/forgot-password')
          .send({ email: address });
        expect(res.status).toBe(204);
      }
    });
  });

  it('buyer register → auto-login bearer → GET /me shows own profile, unverified', async () => {
    const buyerEmail = nextBuyerEmail();
    const registered = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send(registerBody(buyerEmail));
    expect(registered.status).toBe(201);
    expect(registered.body.accessToken).toBeTruthy();

    const me = await request(app.getHttpServer())
      .get('/me')
      .set('authorization', `Bearer ${registered.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.id).toBeDefined();
    expect(me.body.email).toBe(buyerEmail);
    // A buyer sees their OWN profile (name/phone) — their data, not a leak.
    expect(me.body.name).toBe('Kupac Testni');
    expect(me.body.phone).toBe('+381601234567');
    expect(me.body.emailVerified).toBe(false);
    expect(me.body.activeStrikeCount).toBe(0);
    // Ban threshold as data (@so/domain BAN_THRESHOLD) — the profile dots
    // render from this, the client never hardcodes the rule.
    expect(me.body.strikeLimit).toBe(2);
  });

  it('verify-email flips emailVerified; a bad token → 400 VERIFICATION_INVALID', async () => {
    const buyerEmail = nextBuyerEmail();
    const registered = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send(registerBody(buyerEmail));
    expect(registered.status).toBe(201);
    const token = email.tokens.get(buyerEmail);
    expect(token).toBeTruthy();

    const bad = await request(app.getHttpServer())
      .post('/auth/buyer/verify-email')
      .send({ token: 'x'.repeat(40) });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('AUTH_VERIFICATION_INVALID');

    const verified = await request(app.getHttpServer())
      .post('/auth/buyer/verify-email')
      .send({ token });
    expect(verified.status).toBe(204);

    const me = await request(app.getHttpServer())
      .get('/me')
      .set('authorization', `Bearer ${registered.body.accessToken}`);
    expect(me.body.emailVerified).toBe(true);

    // Re-redeeming the (now consumed) token fails opaquely.
    const replay = await request(app.getHttpServer())
      .post('/auth/buyer/verify-email')
      .send({ token });
    expect(replay.status).toBe(400);
  });

  it('register with locale ru → locale persisted + Cyrillic verification mail; default is sr', async () => {
    const ruEmail = nextBuyerEmail();
    const ru = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send({ ...registerBody(ruEmail), locale: 'ru' });
    expect(ru.status).toBe(201);
    const [ruRow] = await db
      .select({ locale: buyers.locale })
      .from(buyers)
      .where(eq(buyers.email, ruEmail));
    expect(ruRow?.locale).toBe('ru');
    expect(email.last.get(ruEmail)?.subject).toMatch(/\p{Script=Cyrillic}/u);

    // No locale in the DTO (older client) → sr default, sr mail.
    const srEmail = nextBuyerEmail();
    const sr = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send(registerBody(srEmail));
    expect(sr.status).toBe(201);
    const [srRow] = await db
      .select({ locale: buyers.locale })
      .from(buyers)
      .where(eq(buyers.email, srEmail));
    expect(srRow?.locale).toBe('sr');
    expect(email.last.get(srEmail)?.subject).toBe('Potvrdite svoj nalog');

    // forgot-password without a DTO locale falls back to the STORED locale.
    const forgot = await request(app.getHttpServer())
      .post('/auth/buyer/forgot-password')
      .send({ email: ruEmail });
    expect(forgot.status).toBe(204);
    expect(email.last.get(ruEmail)?.subject).toMatch(/\p{Script=Cyrillic}/u);
  });

  it('duplicate email registration → 409 AUTH_EMAIL_TAKEN', async () => {
    const buyerEmail = nextBuyerEmail();
    const first1 = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send(registerBody(buyerEmail));
    expect(first1.status).toBe(201);

    const dup = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send({ ...registerBody(buyerEmail), phone: '+381609999999' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('AUTH_EMAIL_TAKEN');
  });

  it('buyer login: correct password → bearer; wrong → 401 (no existence leak)', async () => {
    const buyerEmail = nextBuyerEmail();
    await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send(registerBody(buyerEmail));

    const ok = await request(app.getHttpServer())
      .post('/auth/buyer/login')
      .send({ email: buyerEmail, password: BUYER_PASSWORD });
    expect(ok.status).toBe(201);
    expect(ok.body.accessToken).toBeTruthy();

    const wrong = await request(app.getHttpServer())
      .post('/auth/buyer/login')
      .send({ email: buyerEmail, password: 'wrong-password' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.code).toBe('AUTH_INVALID_CREDENTIALS');

    // Unknown email is indistinguishable from a wrong password.
    const unknown = await request(app.getHttpServer())
      .post('/auth/buyer/login')
      .send({ email: nextBuyerEmail(), password: BUYER_PASSWORD });
    expect(unknown.status).toBe(401);
    expect(unknown.body.code).toBe('AUTH_INVALID_CREDENTIALS');
  });

  it('resend-verification always answers 204 (anti-enumeration)', async () => {
    const buyerEmail = nextBuyerEmail();
    await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send(registerBody(buyerEmail));

    // Known + unknown email both return the same neutral 204.
    const known = await request(app.getHttpServer())
      .post('/auth/buyer/resend-verification')
      .send({ email: buyerEmail });
    expect(known.status).toBe(204);

    const unknown = await request(app.getHttpServer())
      .post('/auth/buyer/resend-verification')
      .send({ email: nextBuyerEmail() });
    expect(unknown.status).toBe(204);
  });

  it('buyer password reset: forgot → reset → new password works, old fails, sessions revoked', async () => {
    const buyerEmail = nextBuyerEmail();
    const registered = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send(registerBody(buyerEmail));
    expect(registered.status).toBe(201);
    const oldRefresh = registered.body.refreshToken as string;

    // forgot always answers 204 (anti-enumeration), whether the email exists...
    const forgot = await request(app.getHttpServer())
      .post('/auth/buyer/forgot-password')
      .send({ email: buyerEmail });
    expect(forgot.status).toBe(204);
    // ...or not.
    const forgotUnknown = await request(app.getHttpServer())
      .post('/auth/buyer/forgot-password')
      .send({ email: nextBuyerEmail() });
    expect(forgotUnknown.status).toBe(204);

    const resetToken = email.resetTokens.get(buyerEmail);
    expect(resetToken).toBeTruthy();

    const newPassword = 'buyer-N3w-pw-xyz';
    const reset = await request(app.getHttpServer())
      .post('/auth/buyer/reset-password')
      .send({ token: resetToken, newPassword });
    expect(reset.status).toBe(204);

    // New password logs in; the old one no longer works.
    const newLogin = await request(app.getHttpServer())
      .post('/auth/buyer/login')
      .send({ email: buyerEmail, password: newPassword });
    expect(newLogin.status).toBe(201);
    const oldLogin = await request(app.getHttpServer())
      .post('/auth/buyer/login')
      .send({ email: buyerEmail, password: BUYER_PASSWORD });
    expect(oldLogin.status).toBe(401);

    // The pre-reset refresh session was revoked.
    const rotate = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: oldRefresh });
    expect(rotate.status).toBe(401);

    // A consumed reset token cannot be replayed.
    const replay = await request(app.getHttpServer())
      .post('/auth/buyer/reset-password')
      .send({ token: resetToken, newPassword: 'buyer-Another-pw' });
    expect(replay.status).toBe(400);
    expect(replay.body.code).toBe('AUTH_RESET_INVALID');
  });

  it('IDOR: CHAIN_OWNER never sees another chain’s venue in GET /venues', async () => {
    const a = await seedChainWithOwner();
    const b = await seedChainWithOwner();

    const agentA = request.agent(app.getHttpServer());
    const loggedIn = await agentA
      .post('/auth/login')
      .send({ email: a.email, password: PASSWORD });
    expect(loggedIn.status).toBe(204);

    const list = await agentA.get('/venues');
    expect(list.status).toBe(200);
    const ids = (list.body as Array<{ id: string }>).map((v) => v.id);
    expect(ids).toContain(a.venueId);
    expect(ids).not.toContain(b.venueId);
  });

  it('escalation: VENUE_STAFF cannot create a venue (CHAIN_OWNER-only) → 403', async () => {
    const { chainId, venueId } = await seedChainWithOwner();
    const email = nextEmail();
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    const staff = first(
      await db
        .insert(users)
        .values({
          chainId,
          email,
          passwordHash,
          name: 'Staff',
          role: 'VENUE_STAFF',
        })
        .returning(),
      'staff',
    );
    await db.insert(userVenues).values({ userId: staff.id, venueId });

    const agent = request.agent(app.getHttpServer());
    const loggedIn = await agent
      .post('/auth/login')
      .send({ email, password: PASSWORD });
    expect(loggedIn.status).toBe(204);

    const created = await agent.post('/venues').send({
      name: 'Sneaky Venue',
      type: 'BAKERY',
      address: 'Testna 2',
      lat: 44.8,
      lng: 20.4,
      pib: nextPib(),
    });
    expect(created.status).toBe(403);
    expect(created.body.requestId).toBeDefined();
  });

  it('liveness: soft-deleted staff rejected despite a valid cookie → 401', async () => {
    const { email } = await seedChainWithOwner();
    const agent = request.agent(app.getHttpServer());
    const loggedIn = await agent
      .post('/auth/login')
      .send({ email, password: PASSWORD });
    expect(loggedIn.status).toBe(204);

    await db
      .update(users)
      .set({ deletedAt: sql`now()` })
      .where(eq(users.email, email));

    const list = await agent.get('/venues');
    expect(list.status).toBe(401);
  });

  it('liveness: BANNED buyer can still GET /me (ban visible)', async () => {
    const buyerEmail = nextBuyerEmail();
    const registered = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send(registerBody(buyerEmail));
    expect(registered.status).toBe(201);
    const token = registered.body.accessToken as string;

    await db
      .update(buyers)
      .set({ status: 'BANNED' })
      .where(eq(buyers.email, buyerEmail));

    const me = await request(app.getHttpServer())
      .get('/me')
      .set('authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.status).toBe('BANNED');
  });

  it('STAFF token on a BUYER route → 403', async () => {
    const { email } = await seedChainWithOwner();
    const agent = request.agent(app.getHttpServer());
    const loggedIn = await agent
      .post('/auth/login')
      .send({ email, password: PASSWORD });
    expect(loggedIn.status).toBe(204);

    const me = await agent.get('/me');
    expect(me.status).toBe(403);
  });

  it('wrong password → 401 AUTH_INVALID_CREDENTIALS (no existence leak)', async () => {
    const { email } = await seedChainWithOwner();
    const res = await login(email, 'pw-wrong');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH_INVALID_CREDENTIALS');
  });
});
