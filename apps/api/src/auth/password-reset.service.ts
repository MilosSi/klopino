import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Locale } from '@so/contracts';
import type { DbExecutor } from '@so/db/client';
import { passwordResetTokens, users } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { and, eq, gt, gte, isNull, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../config/env';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { EmailService } from '../infra/email/email.service';
import { deliverOrContinue } from '../infra/email/email.types';
import {
  BILINGUAL,
  renderEmail,
} from '../infra/email/templates/email-templates';
import { AuthError } from './errors';
import { PasswordService } from './password.service';
import { RefreshService } from './refresh.service';

/** SHA-256 of the opaque token — only this is ever stored (raw never persisted). */
const sha256 = (raw: string): string =>
  createHash('sha256').update(raw).digest('hex');

/**
 * Which mail carries the minted set-password link. CHAIN_INVITE must name the
 * chain (the mail design); STAFF_INVITE is the platform-team variant;
 * RESET takes the requesting panel's language. Wherever the recipient's
 * language is unknown (invites, admin-initiated resets) the mail goes out
 * BILINGUAL — sr first, en below.
 */
export type PasswordEmailSpec =
  | { template: 'RESET'; locale?: Locale }
  | { template: 'CHAIN_INVITE'; chainName: string }
  | { template: 'STAFF_INVITE' };

/**
 * Account recovery for staff/admin email+password accounts. Tokens are
 * opaque, single-use, TTL-bound, stored only as SHA-256; a successful reset (or
 * change) revokes the subject's refresh sessions. Anti-enumeration: forgot()
 * always succeeds (204) and equalizes work for unknown emails.
 */
@Injectable()
export class PasswordResetService {
  // Valid argon2id hash of a throwaway string — verified against on the
  // unknown-email path so forgot() spends comparable CPU whether or not the
  // email exists, mirroring AuthService.login()'s timing defense.
  private static readonly DUMMY_HASH =
    '$argon2id$v=19$m=65536,t=3,p=4$m7CLwZQhsa7GdCYmbVGVVA$X94BIEsijy4iUnrkzHLHbb9PQ806fJ+RIUABD2CobSc';

  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly passwords: PasswordService,
    private readonly refresh: RefreshService,
    private readonly email: EmailService,
    private readonly config: ConfigService<Env, true>,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PasswordResetService.name);
  }

  /**
   * Issue a reset link for `email`. ALWAYS resolves (the controller answers 204)
   * — never reveals whether the email exists, NOR whether it is rate-limited
   * (over the per-email cap it returns the same neutral 204 and just suppresses
   * the email). The raw token is mailed but never logged or stored.
   */
  async forgot(email: string, locale?: Locale): Promise<void> {
    const [user] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, email), notDeleted(users)));

    if (!user) {
      // Spend comparable time to the live path so timing can't enumerate emails.
      await this.passwords.verify(PasswordResetService.DUMMY_HASH, email);
      return;
    }

    const windowStart = new Date(
      Date.now() -
        this.config.get('PASSWORD_RESET_REQUEST_WINDOW_MS', { infer: true }),
    );
    const [counted] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(passwordResetTokens)
      .where(
        and(
          eq(passwordResetTokens.userId, user.id),
          gte(passwordResetTokens.createdAt, windowStart),
        ),
      );
    if (
      (counted?.count ?? 0) >=
      this.config.get('PASSWORD_RESET_REQUEST_LIMIT', { infer: true })
    ) {
      // Over the per-email cap: stop SILENTLY (suppress the email), never a 429.
      // A distinct status here while the unknown-email path returns 204 would be
      // an account-enumeration oracle — an attacker could probe existence by
      // watching for the status flip. Spend comparable CPU and return the same
      // neutral 204; the existence-agnostic per-IP @Throttle on the route stays
      // the flood control that actually 429s.
      await this.passwords.verify(PasswordResetService.DUMMY_HASH, email);
      this.logger.warn(
        { action: 'PASSWORD_RESET_RATE_LIMITED', actorUserId: user.id },
        'password reset request suppressed (per-email cap)',
      );
      return;
    }

    await deliverOrContinue(
      () => this.issueFor(user.id, email, { template: 'RESET', locale }),
      () =>
        this.logger.warn(
          {
            action: 'AUTH_MAIL_UNDELIVERED',
            mail: 'PASSWORD_RESET',
            actorUserId: user.id,
          },
          'auth mail not delivered; request answered as usual',
        ),
    );
    this.logger.info(
      { action: 'PASSWORD_RESET_REQUESTED', actorUserId: user.id },
      'password reset requested',
    );
  }

  /**
   * Mint a set-password token for `userId` and mail the link (set-password token machinery,
   * reused by the invite flow). Invalidates prior un-consumed tokens + the
   * insert run atomically, so only the LATEST link is ever valid (a superseded
   * leaked link is dead). The raw token is mailed, never logged or stored.
   *
   * Admin-initiated callers (chain invite / owner reset) skip forgot()'s
   * anti-enumeration + per-email cap on purpose: the actor is an authenticated
   * ADMIN acting on a known account, not an anonymous requester.
   *
   * `executor`: when the caller passes its own transaction, the invalidate +
   * insert run on it instead of a fresh tx — so the caller can commit the token
   * re-issue atomically with its own writes (e.g. the resend audit row). The
   * mail then goes out inside the caller's tx scope; if that tx later rolls
   * back, the mailed link points at nothing — dead on arrival, never live.
   */
  async issueFor(
    userId: string,
    email: string,
    mail: PasswordEmailSpec,
    executor?: DbExecutor,
  ): Promise<void> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(
      Date.now() + this.config.get('PASSWORD_RESET_TTL_MS', { infer: true }),
    );
    const write = async (tx: DbExecutor): Promise<void> => {
      await tx
        .update(passwordResetTokens)
        .set({ consumedAt: new Date() })
        .where(
          and(
            eq(passwordResetTokens.userId, userId),
            isNull(passwordResetTokens.consumedAt),
          ),
        );
      await tx
        .insert(passwordResetTokens)
        .values({ userId, tokenHash: sha256(token), expiresAt });
    };
    if (executor) await write(executor);
    else await this.db.transaction(write);

    const base = this.config.get('WEB_BASE_URL', { infer: true });
    const resetUrl = `${base}/reset-password?token=${token}`;
    const rendered =
      mail.template === 'CHAIN_INVITE'
        ? renderEmail(
            { kind: 'CHAIN_INVITE', chainName: mail.chainName, resetUrl },
            BILINGUAL,
            base,
          )
        : mail.template === 'STAFF_INVITE'
          ? renderEmail({ kind: 'STAFF_INVITE', resetUrl }, BILINGUAL, base)
          : renderEmail(
              { kind: 'PASSWORD_RESET', audience: 'staff', resetUrl },
              mail.locale ?? BILINGUAL,
              base,
            );
    await this.email.send({ to: email, ...rendered });
  }

  /**
   * Redeem a reset token: set the new password, consume the token, and revoke
   * ALL of the user's refresh sessions — one transaction. Any failure mode
   * (missing/expired/consumed) yields the same opaque RESET_INVALID.
   */
  async reset(token: string, newPassword: string): Promise<void> {
    const [row] = await this.db
      .select({
        id: passwordResetTokens.id,
        userId: passwordResetTokens.userId,
      })
      .from(passwordResetTokens)
      // Defense-in-depth: a soft-deleted (offboarded) user can never redeem a
      // token, even one that escaped consumption. Same opaque RESET_INVALID as
      // any bad token — the endpoint must not become a deletion oracle.
      .innerJoin(
        users,
        and(eq(users.id, passwordResetTokens.userId), notDeleted(users)),
      )
      .where(
        and(
          eq(passwordResetTokens.tokenHash, sha256(token)),
          notDeleted(passwordResetTokens),
          isNull(passwordResetTokens.consumedAt),
          gt(passwordResetTokens.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (!row) throw new AuthError('RESET_INVALID');

    // Hash outside the transaction (argon2 is slow) to keep the tx short.
    const passwordHash = await this.passwords.hash(newPassword);
    await this.db.transaction(async (tx) => {
      // Atomic single-use claim: only the first redeemer flips consumedAt; a
      // racing second request gets 0 rows → treated as already invalid.
      const claimed = await tx
        .update(passwordResetTokens)
        .set({ consumedAt: new Date() })
        .where(
          and(
            eq(passwordResetTokens.id, row.id),
            isNull(passwordResetTokens.consumedAt),
          ),
        )
        .returning({ id: passwordResetTokens.id });
      if (claimed.length === 0) throw new AuthError('RESET_INVALID');
      await tx
        .update(users)
        // passwordSetAt: the person set their OWN password — for an invited
        // owner this is the activation instant (flips resend-invite to 409).
        .set({ passwordHash, passwordSetAt: new Date() })
        .where(eq(users.id, row.userId));
      await this.refresh.revokeAllForSubject('USER', row.userId, {
        executor: tx,
      });
    });
    this.logger.info(
      { action: 'PASSWORD_RESET_COMPLETED', actorUserId: row.userId },
      'password reset completed',
    );
  }

  /**
   * Authenticated self-service change: verify the current password, set the new
   * one, and revoke the user's OTHER sessions (the current device stays in).
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    presentedRefresh: string | undefined,
  ): Promise<void> {
    const [user] = await this.db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(and(eq(users.id, userId), notDeleted(users)));
    if (!user) throw new AuthError('UNAUTHENTICATED');
    if (!(await this.passwords.verify(user.passwordHash, currentPassword))) {
      throw new AuthError('INVALID_CREDENTIALS');
    }

    const passwordHash = await this.passwords.hash(newPassword);
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
      await this.refresh.revokeAllForSubject('USER', userId, {
        exceptPresented: presentedRefresh,
        executor: tx,
      });
    });
    this.logger.info(
      { action: 'PASSWORD_CHANGED', actorUserId: userId },
      'password changed',
    );
  }
}
