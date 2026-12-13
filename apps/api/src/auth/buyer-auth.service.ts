import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthTokensResponse, Locale } from '@so/contracts';
import { buyerAuthTokens, buyers } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { and, eq, gte, isNull, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../config/env';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { EmailService } from '../infra/email/email.service';
import { deliverOrContinue } from '../infra/email/email.types';
import { renderEmail } from '../infra/email/templates/email-templates';
import { AuthError } from './errors';
import { PasswordService } from './password.service';
import { RefreshService } from './refresh.service';
import { TokenService } from './token.service';

/** SHA-256 of the opaque token — only this is ever stored (raw never persisted). */
const sha256 = (raw: string): string =>
  createHash('sha256').update(raw).digest('hex');

/**
 * Buyer auth: email + password. Registration auto-logs-in (issues bearer tokens) but the account cannot RESERVE
 * until the email is verified (enforced in the reserve flow, not here). Passwords
 * are argon2id; verification tokens are opaque, single-use, TTL-bound, stored only
 * as SHA-256. Login has the same timing defense as staff (dummy verify on unknown
 * email) so response time cannot enumerate registered emails.
 */
@Injectable()
export class BuyerAuthService {
  // Valid argon2id hash of a throwaway string — verified against on the
  // unknown-email login path so timing can't enumerate buyer emails.
  private static readonly DUMMY_HASH =
    '$argon2id$v=19$m=65536,t=3,p=4$m7CLwZQhsa7GdCYmbVGVVA$X94BIEsijy4iUnrkzHLHbb9PQ806fJ+RIUABD2CobSc';

  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly tokens: TokenService,
    private readonly refresh: RefreshService,
    private readonly passwords: PasswordService,
    private readonly email: EmailService,
    private readonly config: ConfigService<Env, true>,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(BuyerAuthService.name);
  }

  /**
   * Register a buyer: hash the password, create the account (email partial-unique
   * → a live duplicate is EMAIL_TAKEN), issue a verification token, mail it, and
   * return bearer tokens (auto-login, unverified). A soft-deleted account with the
   * same email does not conflict — the email is reusable.
   */
  async register(input: {
    name: string;
    email: string;
    password: string;
    phone: string;
    locale?: Locale;
  }): Promise<AuthTokensResponse> {
    const passwordHash = await this.passwords.hash(input.password);
    const rawToken = randomBytes(32).toString('base64url');

    const buyerId = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(buyers)
        .values({
          name: input.name,
          email: input.email,
          passwordHash,
          phone: input.phone,
          locale: input.locale ?? 'sr',
        })
        .onConflictDoNothing()
        .returning({ id: buyers.id });
      // Empty ⇒ a live account already holds this email (partial unique hit).
      if (!created) throw new AuthError('EMAIL_TAKEN');
      await tx.insert(buyerAuthTokens).values({
        buyerId: created.id,
        purpose: 'EMAIL_VERIFICATION',
        tokenHash: sha256(rawToken),
        expiresAt: this.verificationExpiry(),
      });
      return created.id;
    });

    await deliverOrContinue(
      () => this.sendVerification(input.email, rawToken, input.locale),
      () => this.logUndelivered('BUYER_VERIFICATION', buyerId),
    );
    this.logger.info(
      { action: 'BUYER_REGISTER', actorBuyerId: buyerId },
      'buyer registered',
    );
    return this.issueTokens(buyerId);
  }

  /** Email + password → bearer tokens. Unverified buyers may log in (browse). */
  async login(email: string, password: string): Promise<AuthTokensResponse> {
    const [buyer] = await this.db
      .select({ id: buyers.id, passwordHash: buyers.passwordHash })
      .from(buyers)
      .where(and(eq(buyers.email, email), notDeleted(buyers)));
    const ok = await this.passwords.verify(
      buyer?.passwordHash ?? BuyerAuthService.DUMMY_HASH,
      password,
    );
    if (!buyer || !ok) {
      this.logger.warn(
        { action: 'BUYER_LOGIN', outcome: 'FAILURE' },
        'buyer login failed',
      );
      throw new AuthError('INVALID_CREDENTIALS');
    }
    this.logger.info(
      { action: 'BUYER_LOGIN', outcome: 'SUCCESS', actorBuyerId: buyer.id },
      'buyer login succeeded',
    );
    return this.issueTokens(buyer.id);
  }

  /**
   * Redeem a verification token → mark the email confirmed. Single-use: the
   * atomic claim (set consumedAt where still null) also serializes a double tap;
   * any failure mode (missing / expired / consumed) is the same opaque reason.
   * Idempotent for the buyer's status: an already-verified buyer stays verified.
   */
  async verifyEmail(rawToken: string): Promise<void> {
    const [row] = await this.db
      .select({ id: buyerAuthTokens.id, buyerId: buyerAuthTokens.buyerId })
      .from(buyerAuthTokens)
      .where(
        and(
          eq(buyerAuthTokens.tokenHash, sha256(rawToken)),
          eq(buyerAuthTokens.purpose, 'EMAIL_VERIFICATION'),
          notDeleted(buyerAuthTokens),
          isNull(buyerAuthTokens.consumedAt),
          sql`${buyerAuthTokens.expiresAt} > now()`,
        ),
      )
      .limit(1);
    if (!row) throw new AuthError('VERIFICATION_INVALID');

    await this.db.transaction(async (tx) => {
      const claimed = await tx
        .update(buyerAuthTokens)
        .set({ consumedAt: new Date() })
        .where(
          and(
            eq(buyerAuthTokens.id, row.id),
            isNull(buyerAuthTokens.consumedAt),
          ),
        )
        .returning({ id: buyerAuthTokens.id });
      if (claimed.length === 0) throw new AuthError('VERIFICATION_INVALID');
      // Set only if still unverified so a re-verify never moves the timestamp.
      await tx
        .update(buyers)
        .set({ emailVerifiedAt: new Date() })
        .where(and(eq(buyers.id, row.buyerId), isNull(buyers.emailVerifiedAt)));
    });
    this.logger.info(
      { action: 'BUYER_EMAIL_VERIFIED', actorBuyerId: row.buyerId },
      'buyer email verified',
    );
  }

  /**
   * Resend a verification link. ALWAYS resolves (the controller answers 204) —
   * never reveals whether the email exists or is already verified. Only sends when
   * a live, still-unverified account exists and is under the per-email cap; a
   * re-request invalidates prior un-consumed verification tokens.
   */
  async resendVerification(email: string, locale?: Locale): Promise<void> {
    const [buyer] = await this.db
      .select({
        id: buyers.id,
        emailVerifiedAt: buyers.emailVerifiedAt,
        locale: buyers.locale,
      })
      .from(buyers)
      .where(and(eq(buyers.email, email), notDeleted(buyers)));
    if (!buyer || buyer.emailVerifiedAt !== null) return;

    const windowStart = new Date(
      Date.now() -
        this.config.get('EMAIL_VERIFICATION_REQUEST_WINDOW_MS', {
          infer: true,
        }),
    );
    const [counted] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(buyerAuthTokens)
      .where(
        and(
          eq(buyerAuthTokens.buyerId, buyer.id),
          eq(buyerAuthTokens.purpose, 'EMAIL_VERIFICATION'),
          gte(buyerAuthTokens.createdAt, windowStart),
        ),
      );
    if (
      (counted?.count ?? 0) >=
      this.config.get('EMAIL_VERIFICATION_REQUEST_LIMIT', { infer: true })
    ) {
      this.logger.warn(
        { action: 'BUYER_VERIFICATION_RATE_LIMITED', actorBuyerId: buyer.id },
        'verification resend suppressed (per-email cap)',
      );
      return;
    }

    const rawToken = randomBytes(32).toString('base64url');
    await this.db.transaction(async (tx) => {
      await tx
        .update(buyerAuthTokens)
        .set({ consumedAt: new Date() })
        .where(
          and(
            eq(buyerAuthTokens.buyerId, buyer.id),
            eq(buyerAuthTokens.purpose, 'EMAIL_VERIFICATION'),
            isNull(buyerAuthTokens.consumedAt),
          ),
        );
      await tx.insert(buyerAuthTokens).values({
        buyerId: buyer.id,
        purpose: 'EMAIL_VERIFICATION',
        tokenHash: sha256(rawToken),
        expiresAt: this.verificationExpiry(),
      });
    });
    // Request locale wins (the client's live language); stored one is the
    // fallback for older clients that don't send it.
    await deliverOrContinue(
      () => this.sendVerification(email, rawToken, locale ?? buyer.locale),
      () => this.logUndelivered('BUYER_VERIFICATION', buyer.id),
    );
    this.logger.info(
      { action: 'BUYER_VERIFICATION_RESENT', actorBuyerId: buyer.id },
      'buyer verification resent',
    );
  }

  /**
   * Issue a buyer password-reset link. ALWAYS resolves (the controller answers
   * 204) — never reveals whether the email exists, nor whether it is rate-limited
   * (same neutral 204 either way). Mirrors the staff forgot() end to end,
   * buyer-scoped; reuses the PASSWORD_RESET_* knobs.
   */
  async forgotPassword(email: string, locale?: Locale): Promise<void> {
    const [buyer] = await this.db
      .select({ id: buyers.id, locale: buyers.locale })
      .from(buyers)
      .where(and(eq(buyers.email, email), notDeleted(buyers)));
    if (!buyer) {
      // Spend comparable time to the live path so timing can't enumerate emails.
      await this.passwords.verify(BuyerAuthService.DUMMY_HASH, email);
      return;
    }

    const windowStart = new Date(
      Date.now() -
        this.config.get('PASSWORD_RESET_REQUEST_WINDOW_MS', { infer: true }),
    );
    const [counted] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(buyerAuthTokens)
      .where(
        and(
          eq(buyerAuthTokens.buyerId, buyer.id),
          eq(buyerAuthTokens.purpose, 'PASSWORD_RESET'),
          gte(buyerAuthTokens.createdAt, windowStart),
        ),
      );
    if (
      (counted?.count ?? 0) >=
      this.config.get('PASSWORD_RESET_REQUEST_LIMIT', { infer: true })
    ) {
      // Over the per-email cap: stop SILENTLY (no distinct status → no oracle).
      await this.passwords.verify(BuyerAuthService.DUMMY_HASH, email);
      this.logger.warn(
        { action: 'BUYER_PASSWORD_RESET_RATE_LIMITED', actorBuyerId: buyer.id },
        'buyer password reset request suppressed (per-email cap)',
      );
      return;
    }

    const rawToken = randomBytes(32).toString('base64url');
    await this.db.transaction(async (tx) => {
      await tx
        .update(buyerAuthTokens)
        .set({ consumedAt: new Date() })
        .where(
          and(
            eq(buyerAuthTokens.buyerId, buyer.id),
            eq(buyerAuthTokens.purpose, 'PASSWORD_RESET'),
            isNull(buyerAuthTokens.consumedAt),
          ),
        );
      await tx.insert(buyerAuthTokens).values({
        buyerId: buyer.id,
        purpose: 'PASSWORD_RESET',
        tokenHash: sha256(rawToken),
        expiresAt: this.resetExpiry(),
      });
    });

    const base = this.config.get('WEB_BASE_URL', { infer: true });
    const resetUrl = `${base}/reset-password?token=${rawToken}`;
    await deliverOrContinue(
      () =>
        this.email.send({
          to: email,
          ...renderEmail(
            { kind: 'PASSWORD_RESET', audience: 'buyer', resetUrl },
            // Request locale wins; the stored one covers older clients.
            locale ?? buyer.locale,
            base,
          ),
        }),
      () => this.logUndelivered('BUYER_PASSWORD_RESET', buyer.id),
    );
    this.logger.info(
      { action: 'BUYER_PASSWORD_RESET_REQUESTED', actorBuyerId: buyer.id },
      'buyer password reset requested',
    );
  }

  /**
   * Redeem a buyer reset token: set the new password, consume the token, and
   * revoke ALL of the buyer's refresh sessions — one transaction. Any failure
   * mode (missing / expired / consumed) yields the same opaque RESET_INVALID.
   */
  async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    const [row] = await this.db
      .select({ id: buyerAuthTokens.id, buyerId: buyerAuthTokens.buyerId })
      .from(buyerAuthTokens)
      .where(
        and(
          eq(buyerAuthTokens.tokenHash, sha256(rawToken)),
          eq(buyerAuthTokens.purpose, 'PASSWORD_RESET'),
          notDeleted(buyerAuthTokens),
          isNull(buyerAuthTokens.consumedAt),
          sql`${buyerAuthTokens.expiresAt} > now()`,
        ),
      )
      .limit(1);
    if (!row) throw new AuthError('RESET_INVALID');

    // Hash outside the transaction (argon2 is slow) to keep the tx short.
    const passwordHash = await this.passwords.hash(newPassword);
    await this.db.transaction(async (tx) => {
      const claimed = await tx
        .update(buyerAuthTokens)
        .set({ consumedAt: new Date() })
        .where(
          and(
            eq(buyerAuthTokens.id, row.id),
            isNull(buyerAuthTokens.consumedAt),
          ),
        )
        .returning({ id: buyerAuthTokens.id });
      if (claimed.length === 0) throw new AuthError('RESET_INVALID');
      await tx
        .update(buyers)
        .set({ passwordHash })
        .where(eq(buyers.id, row.buyerId));
      await this.refresh.revokeAllForSubject('BUYER', row.buyerId, {
        executor: tx,
      });
    });
    this.logger.info(
      { action: 'BUYER_PASSWORD_RESET_COMPLETED', actorBuyerId: row.buyerId },
      'buyer password reset completed',
    );
  }

  private verificationExpiry(): Date {
    return new Date(
      Date.now() +
        this.config.get('EMAIL_VERIFICATION_TTL_MS', { infer: true }),
    );
  }

  private resetExpiry(): Date {
    return new Date(
      Date.now() + this.config.get('PASSWORD_RESET_TTL_MS', { infer: true }),
    );
  }

  private logUndelivered(mail: string, actorBuyerId: string): void {
    this.logger.warn(
      { action: 'AUTH_MAIL_UNDELIVERED', mail, actorBuyerId },
      'auth mail not delivered; request answered as usual',
    );
  }

  private async sendVerification(
    email: string,
    rawToken: string,
    locale?: Locale,
  ): Promise<void> {
    const base = this.config.get('WEB_BASE_URL', { infer: true });
    const verifyUrl = `${base}/verify-email?token=${rawToken}`;
    await this.email.send({
      to: email,
      ...renderEmail(
        { kind: 'BUYER_VERIFICATION', verifyUrl },
        locale ?? 'sr',
        base,
      ),
    });
  }

  private async issueTokens(buyerId: string): Promise<AuthTokensResponse> {
    return {
      accessToken: this.tokens.signAccess({ sub: buyerId, kind: 'BUYER' }),
      refreshToken: await this.refresh.issue('BUYER', buyerId),
    };
  }
}
