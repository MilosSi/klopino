import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AdminStaffCreateRequest,
  AdminStaffItem,
  AdminStaffListQuery,
  AdminStaffListResponse,
} from '@so/contracts';
import { passwordResetTokens, users } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { AuditService } from '../audit/audit.service';
import { PasswordResetService } from '../auth/password-reset.service';
import { PasswordService } from '../auth/password.service';
import { RefreshService } from '../auth/refresh.service';
import { escapeLike } from '../common/escape-like';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { AdminStaffError } from './admin-staff.errors';
import { OnboardingConflictError } from './chain-onboarding.errors';

/**
 * Postgres unique-violation (23505) on the live-email partial index. Drizzle
 * wraps driver errors (the PostgresError may sit on `cause`), so walk the
 * chain. The tx only inserts users + audit_events (no unique there), but the
 * constraint name is still matched to keep this precise.
 */
function isEmailUniqueViolation(error: unknown): boolean {
  for (
    let e = error;
    typeof e === 'object' && e !== null;
    e = (e as { cause?: unknown }).cause
  ) {
    const { code, constraint_name: constraint } = e as {
      code?: unknown;
      constraint_name?: unknown;
    };
    if (code === '23505' && constraint === 'users_email_unique') return true;
  }
  return false;
}

/**
 * The platform team: flat ADMIN accounts, no roles or
 * permissions among them — every admin sees the same panel. Growth goes through
 * the INVITE flow only (mirror of the chain-owner onboarding): the new
 * account starts with an UNUSABLE password hash (argon2id of a discarded
 * random secret) and `passwordSetAt` NULL; it activates only by completing the
 * mailed set-password link. Minting ADMIN stays admin-only by the domain
 * anti-escalation rule (`canAssignRole`: only an ADMIN passes for an ADMIN
 * target) — here the controller's `@Roles('ADMIN')` IS that rule, since every
 * caller of this surface is already the only role allowed to mint the target.
 *
 * Offboard: DELETE /users/:id (UserService.remove) deliberately refuses
 * chain-level targets, so the admin surface has its own soft-delete with the
 * self-offboard guard; the JwtAuthGuard reloads the live row per request, so a
 * soft-deleted admin's access tokens die instantly, and the offboard tx also
 * revokes the refresh-token family and consumes open invite/reset links.
 */
@Injectable()
export class AdminStaffService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly passwords: PasswordService,
    private readonly passwordReset: PasswordResetService,
    private readonly refresh: RefreshService,
    private readonly audit: AuditService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AdminStaffService.name);
  }

  /**
   * GET /admin/staff : one server-side page of the platform
   * team under q (escaped contains over name OR email) + invite filter, with
   * name/createdAt sort. `inviteCounts` honours q but never the invite filter
   * (pill counts pattern), computed in a single grouped pass; `total` derives
   * from the same pass, so the envelope is always self-consistent.
   */
  async list(
    actorUserId: string,
    query: AdminStaffListQuery,
  ): Promise<AdminStaffListResponse> {
    const scope: SQL[] = [this.platformAdminWhere()];
    const q = query.q?.trim() ?? '';
    if (q.length > 0) {
      // Wildcards in q must match literally — an unescaped '%' would widen a
      // contains-search into everything. `or` never returns undefined for a
      // non-empty arg list.
      scope.push(
        or(
          ilike(users.name, `%${escapeLike(q)}%`),
          ilike(users.email, `%${escapeLike(q)}%`),
        ) as SQL,
      );
    }

    const [counted] = await this.db
      .select({
        active: sql<number>`count(*) filter (where ${users.passwordSetAt} is not null)::int`,
        pending: sql<number>`count(*) filter (where ${users.passwordSetAt} is null)::int`,
      })
      .from(users)
      .where(and(...scope));
    const inviteCounts = {
      active: counted?.active ?? 0,
      pending: counted?.pending ?? 0,
    };
    const total = query.invite
      ? inviteCounts[query.invite]
      : inviteCounts.active + inviteCounts.pending;

    const rowScope =
      query.invite === undefined
        ? scope
        : [
            ...scope,
            query.invite === 'pending'
              ? isNull(users.passwordSetAt)
              : isNotNull(users.passwordSetAt),
          ];

    const sortColumn = {
      name: users.name,
      createdAt: users.createdAt,
    }[query.sort];
    const direction = query.desc ? desc : asc;
    const rows = await this.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        createdAt: users.createdAt,
        passwordSetAt: users.passwordSetAt,
      })
      .from(users)
      .where(and(...rowScope))
      // Stable pagination: id as the tiebreak (uuidv7 — time-ordered).
      .orderBy(direction(sortColumn), asc(users.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    return {
      items: rows.map((row) => this.toItem(row, actorUserId)),
      total,
      inviteCounts,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** POST /admin/staff — mint an invited ADMIN (unusable hash, invite mail post-commit). */
  async create(
    actorUserId: string,
    dto: AdminStaffCreateRequest,
  ): Promise<AdminStaffItem> {
    // Live-email uniqueness pre-check (partial unique index is the backstop).
    const [clash] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, dto.email), notDeleted(users)));
    if (clash) throw new OnboardingConflictError('EMAIL_TAKEN');

    // Unusable password: hash a random secret and forget it — no credential
    // can ever verify until the invite is completed (same as chain onboarding).
    const passwordHash = await this.passwords.hash(
      randomBytes(32).toString('base64url'),
    );

    let created: {
      id: string;
      name: string;
      email: string;
      createdAt: Date;
      passwordSetAt: Date | null;
    };
    try {
      created = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(users)
          .values({
            chainId: null,
            email: dto.email,
            name: dto.name,
            role: 'ADMIN',
            passwordHash,
            // NULL until the invite completes — invitePending keys off this.
            passwordSetAt: null,
          })
          .returning({
            id: users.id,
            name: users.name,
            email: users.email,
            createdAt: users.createdAt,
            passwordSetAt: users.passwordSetAt,
          });
        if (!row) throw new Error('admin insert returned no row');
        await this.audit.record(tx, {
          actorUserId,
          action: 'USER_CREATE',
          targetType: 'user',
          targetId: row.id,
          payload: { role: 'ADMIN', via: 'INVITE' },
        });
        return row;
      });
    } catch (error) {
      // Belt-and-suspenders behind the pre-check above: a concurrent create
      // can land between the SELECT and this INSERT — the partial unique
      // index then raises 23505, surfaced as the same 409 the pre-check gives.
      // (The tx has already rolled back by the time we're here.)
      if (isEmailUniqueViolation(error)) {
        throw new OnboardingConflictError('EMAIL_TAKEN');
      }
      throw error;
    }

    // Invite email AFTER commit: a mail hiccup must not roll back the account
    // — the admin can always „Pošalji pozivnicu ponovo" from the table.
    try {
      await this.passwordReset.issueFor(created.id, created.email, {
        template: 'STAFF_INVITE',
      });
    } catch {
      this.logger.warn(
        { action: 'ADMIN_INVITE_SEND_FAILED', targetId: created.id },
        'invite email failed — resend available from the staff table',
      );
    }

    this.logger.info(
      { action: 'USER_CREATE', actorUserId, targetId: created.id },
      'platform admin invited',
    );
    return this.toItem(created, actorUserId);
  }

  /** POST /admin/staff/:id/resend-invite — re-mail while invitePending; 409 once active. */
  async resendInvite(actorUserId: string, targetId: string): Promise<void> {
    const target = await this.loadPlatformAdmin(targetId);
    if (target.passwordSetAt !== null) {
      throw new AdminStaffError('STAFF_ALREADY_ACTIVE');
    }
    // Audit row + token re-issue commit atomically (issueFor writes on OUR tx
    // via its executor parameter — the smallest inversion of its built-in tx).
    // The audit write goes first so the mail send is the last step: a failed
    // DB write can never have mailed a live link.
    await this.db.transaction(async (tx) => {
      await this.audit.record(tx, {
        actorUserId,
        action: 'ADMIN_INVITE_RESENT',
        targetType: 'user',
        targetId,
      });
      await this.passwordReset.issueFor(
        target.id,
        target.email,
        { template: 'STAFF_INVITE' },
        tx,
      );
    });
    this.logger.info(
      { action: 'ADMIN_INVITE_RESENT', actorUserId, targetId },
      'platform admin invite re-sent',
    );
  }

  /** DELETE /admin/staff/:id — offboard (soft delete); 409 on self, 404 on non-admin targets. */
  async offboard(actorUserId: string, targetId: string): Promise<void> {
    const target = await this.loadPlatformAdmin(targetId);
    if (target.id === actorUserId) {
      throw new AdminStaffError('STAFF_SELF_OFFBOARD');
    }
    await this.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ deletedAt: new Date() })
        .where(and(eq(users.id, targetId), notDeleted(users)));
      // Everything dies with the account, in the SAME tx: the refresh-token
      // family (same revoke-all machinery password reset/change use — without
      // it a stolen refresh token could keep minting access tokens) and any
      // open set-password/invite links.
      await this.refresh.revokeAllForSubject('USER', targetId, {
        executor: tx,
      });
      await tx
        .update(passwordResetTokens)
        .set({ consumedAt: new Date() })
        .where(
          and(
            eq(passwordResetTokens.userId, targetId),
            isNull(passwordResetTokens.consumedAt),
          ),
        );
      await this.audit.record(tx, {
        actorUserId,
        action: 'USER_DELETE',
        targetType: 'user',
        targetId,
        payload: { role: 'ADMIN' },
      });
    });
    this.logger.info(
      { action: 'USER_DELETE', actorUserId, targetId },
      'platform admin offboarded',
    );
  }

  /** Live platform-admin rows only: role ADMIN, chainless, not soft-deleted. */
  private platformAdminWhere(): SQL {
    // `and` never returns undefined for a non-empty arg list.
    return and(
      eq(users.role, 'ADMIN'),
      isNull(users.chainId),
      notDeleted(users),
    ) as SQL;
  }

  /**
   * Resolve a platform-admin target or 404 — missing, soft-deleted, or any
   * non-admin id (the resource-scoping convention: this surface cannot even
   * see chain staff, so a wrong id yields "not found", never a hint).
   */
  private async loadPlatformAdmin(targetId: string): Promise<{
    id: string;
    email: string;
    passwordSetAt: Date | null;
  }> {
    const [target] = await this.db
      .select({
        id: users.id,
        email: users.email,
        passwordSetAt: users.passwordSetAt,
      })
      .from(users)
      .where(and(eq(users.id, targetId), this.platformAdminWhere()));
    if (!target) throw new NotFoundException();
    return target;
  }

  private toItem(
    row: {
      id: string;
      name: string;
      email: string;
      createdAt: Date;
      passwordSetAt: Date | null;
    },
    actorUserId: string,
  ): AdminStaffItem {
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      createdAt: row.createdAt,
      invitePending: row.passwordSetAt === null,
      isSelf: row.id === actorUserId,
    };
  }
}
