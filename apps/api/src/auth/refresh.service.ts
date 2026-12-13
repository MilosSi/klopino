import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DbExecutor } from '@so/db/client';
import { refreshTokens } from '@so/db/schema';
import { assertNever, type RefreshSubjectKind } from '@so/domain';
import { and, eq, isNotNull, isNull, lt, ne, or } from 'drizzle-orm';
import { randomBytes, createHash } from 'node:crypto';
import { uuidv7 } from 'uuidv7';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import type { Env } from '../config/env';
import { AuthError } from './errors';

export interface IssuedRefresh {
  readonly token: string;
  readonly subjectKind: RefreshSubjectKind;
  readonly subjectId: string;
  readonly remember: boolean;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class RefreshService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private ttlDays(kind: RefreshSubjectKind): number {
    // Exhaustive switch (not a binary ternary): adding a third subject kind
    // must break compilation here rather than silently inherit the staff TTL.
    switch (kind) {
      case 'BUYER':
        return this.config.get('REFRESH_TTL_BUYER_DAYS', { infer: true });
      case 'USER':
        return this.config.get('REFRESH_TTL_STAFF_DAYS', { infer: true });
      default:
        return assertNever(kind);
    }
  }

  /** Start a fresh family (login / register). Returns the raw token. */
  async issue(
    subjectKind: RefreshSubjectKind,
    subjectId: string,
    remember = false,
  ): Promise<string> {
    return this.insertInFamily(subjectKind, subjectId, uuidv7(), remember);
  }

  private async insertInFamily(
    subjectKind: RefreshSubjectKind,
    subjectId: string,
    familyId: string,
    remember: boolean,
  ): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.db.insert(refreshTokens).values({
      subjectKind,
      subjectId,
      familyId,
      remember,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + this.ttlDays(subjectKind) * 86_400_000),
    });
    await this.pruneDead(subjectKind, subjectId);
    return token;
  }

  /**
   * Prune this subject's already-dead rows (expired OR revoked) on every issue.
   * Bounds `refresh_tokens` growth without a cron: each login/rotation cleans up
   * after the subject. A rotated-but-not-revoked row is kept (still needed for
   * reuse detection until it expires).
   */
  private async pruneDead(
    subjectKind: RefreshSubjectKind,
    subjectId: string,
  ): Promise<void> {
    await this.db
      .delete(refreshTokens)
      .where(
        and(
          eq(refreshTokens.subjectKind, subjectKind),
          eq(refreshTokens.subjectId, subjectId),
          or(
            lt(refreshTokens.expiresAt, new Date()),
            isNotNull(refreshTokens.revokedAt),
          ),
        ),
      );
  }

  /** Rotate a presented token. Reuse of a spent token revokes the whole family. */
  async rotate(presented: string): Promise<IssuedRefresh> {
    const [row] = await this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, hashToken(presented)))
      .limit(1);
    if (!row) throw new AuthError('UNAUTHENTICATED');
    if (row.revokedAt || row.rotatedAt) {
      // Reuse of a spent/revoked token: kill the entire family.
      await this.revokeFamily(row.familyId);
      throw new AuthError('UNAUTHENTICATED');
    }
    if (row.expiresAt.getTime() < Date.now())
      throw new AuthError('UNAUTHENTICATED');
    // Atomic claim: only one concurrent rotation can flip rotatedAt. If another
    // request already claimed it, we get 0 rows back -> treat as reuse (revoke
    // the family) so a stolen+racing token cannot double-spend.
    const claimed = await this.db
      .update(refreshTokens)
      .set({ rotatedAt: new Date() })
      .where(
        and(
          eq(refreshTokens.id, row.id),
          isNull(refreshTokens.rotatedAt),
          isNull(refreshTokens.revokedAt),
        ),
      )
      .returning({ id: refreshTokens.id });
    if (claimed.length === 0) {
      await this.revokeFamily(row.familyId);
      throw new AuthError('UNAUTHENTICATED');
    }
    const token = await this.insertInFamily(
      row.subjectKind,
      row.subjectId,
      row.familyId,
      row.remember,
    );
    return {
      token,
      subjectKind: row.subjectKind,
      subjectId: row.subjectId,
      remember: row.remember,
    };
  }

  /** Logout: revoke the family the presented token belongs to. No-op if unknown. */
  async revoke(presented: string): Promise<void> {
    const [row] = await this.db
      .select({ familyId: refreshTokens.familyId })
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, hashToken(presented)))
      .limit(1);
    if (row) await this.revokeFamily(row.familyId);
  }

  /**
   * Revoke EVERY live session of a subject — used when the password changes
   * (reset or self-service change) so leaked sessions cannot outlive it. Pass
   * `exceptPresented` to keep the caller's own session alive (change-password
   * keeps the current device signed in, kills the rest). `executor` lets the
   * caller run this inside their password-update transaction (one atomic write).
   */
  async revokeAllForSubject(
    subjectKind: RefreshSubjectKind,
    subjectId: string,
    opts: { exceptPresented?: string; executor?: DbExecutor } = {},
  ): Promise<void> {
    const db = opts.executor ?? this.db;
    let exceptFamilyId: string | undefined;
    if (opts.exceptPresented) {
      const [row] = await db
        .select({ familyId: refreshTokens.familyId })
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, hashToken(opts.exceptPresented)))
        .limit(1);
      exceptFamilyId = row?.familyId;
    }
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(refreshTokens.subjectKind, subjectKind),
          eq(refreshTokens.subjectId, subjectId),
          isNull(refreshTokens.revokedAt),
          // undefined is ignored by drizzle's and(): no exception → revoke all.
          exceptFamilyId
            ? ne(refreshTokens.familyId, exceptFamilyId)
            : undefined,
        ),
      );
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(refreshTokens.familyId, familyId),
          isNull(refreshTokens.revokedAt),
        ),
      );
  }
}
