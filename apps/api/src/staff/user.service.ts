import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  SelfProfileUpdateRequest,
  StaffUpdateRequest,
  StaffListItem,
  UploadTargetResponse,
  UserCreateRequest,
} from '@so/contracts';
import { type DbExecutor } from '@so/db/client';
import { chains, userVenues, users, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { canAssignRole, type StaffRole } from '@so/domain';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from '../auth/password.service';
import type { StaffPrincipal } from '../auth/principal';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { OnboardingConflictError } from '../admin/chain-onboarding.errors';
import { StorageService } from '../infra/storage/storage.service';
import { accessibleVenueIds } from './access';
import { AVATAR_CONSTRAINTS } from './avatar.constants';
import { RoleAssignError } from './role-assign.errors';
import { safeError } from '../infra/safe-error';

// Roles whose authority scope is the chain itself (no venue assignments).
const CHAIN_LEVEL_ROLES: ReadonlySet<StaffRole> = new Set([
  'ADMIN',
  'CHAIN_OWNER',
]);

/**
 * Staff user creation with anti-escalation. The actor's authority
 * comes ONLY from `actor.ctx` (the session-derived scope); the request body
 * supplies the *target* (role, venueIds) but NEVER the authorization scope. Every
 * grant is gated by the pure `canAssignRole` predicate — a CHAIN_OWNER reaching a
 * venue in another chain, or any actor minting ADMIN, fails it and yields 403.
 *
 * Scope resolution:
 *  - chain-level target (ADMIN / CHAIN_OWNER): the chain is the actor's own
 *    chain (CHAIN_OWNER from session); an ADMIN target carries no chain. An
 *    ADMIN actor minting a CHAIN_OWNER is out of scope for THIS endpoint — chains
 *    + their first owner are created atomically via POST /admin/chains.
 *  - venue-level target (VENUE_OWNER / VENUE_STAFF): each venueId's chain is read
 *    from the DB and authorized individually; the user's chainId is that shared
 *    chain, and one user_venues row is written per venueId.
 */
@Injectable()
export class UserService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(UserService.name);
  }

  /** Who-am-I for the authenticated staff account: fresh row, soft-delete respected. */
  async getMe(userId: string): Promise<{
    id: string;
    email: string;
    name: string;
    role: StaffRole;
    chainId: string | null;
    chainName: string | null;
    avatarUrl: string | null;
    venues: { id: string; name: string }[];
  }> {
    const [row] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        chainId: users.chainId,
        chainName: chains.name,
        avatarKey: users.avatarKey,
      })
      .from(users)
      .leftJoin(chains, eq(users.chainId, chains.id))
      .where(and(eq(users.id, userId), notDeleted(users)));
    if (!row) {
      throw new NotFoundException();
    }
    const assignments = await this.db
      .select({ id: venues.id, name: venues.name })
      .from(userVenues)
      .innerJoin(venues, eq(userVenues.venueId, venues.id))
      .where(
        and(
          eq(userVenues.userId, userId),
          notDeleted(userVenues),
          notDeleted(venues),
        ),
      )
      .orderBy(asc(venues.name));
    const { avatarKey, ...rest } = row;
    return {
      ...rest,
      avatarUrl: avatarKey ? await this.avatarUrlOf(avatarKey) : null,
      venues: assignments,
    };
  }

  async create(
    actor: StaffPrincipal,
    dto: UserCreateRequest,
  ): Promise<typeof users.$inferSelect> {
    const user = CHAIN_LEVEL_ROLES.has(dto.role)
      ? await this.createChainLevel(actor, dto)
      : await this.createVenueLevel(actor, dto);
    this.logger.info(
      { action: 'USER_CREATE', actorUserId: actor.userId, targetId: user.id },
      'staff user created',
    );
    return user;
  }

  private async createChainLevel(
    actor: StaffPrincipal,
    dto: UserCreateRequest,
  ): Promise<typeof users.$inferSelect> {
    // The chain is the ACTOR's chain (from the session), never the body. An ADMIN
    // actor has no chain; the only chain-level role canAssignRole lets a non-admin
    // mint is CHAIN_OWNER (own chain). An ADMIN target gets chainId null.
    const chainId = dto.role === 'ADMIN' ? null : actor.chainId;

    // For canAssignRole, the scope chainId for an ADMIN target is irrelevant
    // (only an ADMIN actor passes, ignoring scope). Use the actor chain as a
    // stable placeholder so a non-admin actor is still rejected for ADMIN.
    const scopeChainId = chainId ?? actor.chainId;
    if (!canAssignRole(actor.ctx, dto.role, { chainId: scopeChainId })) {
      throw new RoleAssignError();
    }

    await this.assertEmailFree(dto.email, chainId);
    const passwordHash = await this.passwords.hash(dto.password);

    return this.db.transaction(async (tx) => {
      const user = await this.insertUser(tx, {
        chainId,
        email: dto.email,
        name: dto.name,
        role: dto.role,
        passwordHash,
      });
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        action: 'USER_CREATE',
        targetType: 'user',
        targetId: user.id,
      });
      return user;
    });
  }

  private async createVenueLevel(
    actor: StaffPrincipal,
    dto: UserCreateRequest,
  ): Promise<typeof users.$inferSelect> {
    if (dto.venueIds.length === 0) {
      // A venue role with no venue to scope it to is meaningless — refuse it as
      // an unassignable role rather than create a danling account.
      throw new RoleAssignError();
    }

    // Read each target venue's chain. Soft-deleted/missing venues simply don't
    // come back, so they can't be authorized — the authorization below fails.
    const rows = await this.db
      .select({ id: venues.id, chainId: venues.chainId })
      .from(venues)
      .where(and(inArray(venues.id, dto.venueIds), notDeleted(venues)));
    const byId = new Map(rows.map((v) => [v.id, v.chainId]));

    const chainIds = new Set<string>();
    for (const venueId of dto.venueIds) {
      const venueChainId = byId.get(venueId);
      // Missing venue OR scope failure → 403. Authorization uses the actor's
      // session ctx and the venue's REAL chain (DB), never anything from the body.
      if (
        venueChainId === undefined ||
        !canAssignRole(actor.ctx, dto.role, {
          chainId: venueChainId,
          venueId,
        })
      ) {
        throw new RoleAssignError();
      }
      chainIds.add(venueChainId);
    }

    // All assigned venues must share one chain — a user belongs to a single chain.
    if (chainIds.size !== 1) {
      throw new RoleAssignError();
    }
    const [chainId] = [...chainIds];
    if (!chainId) throw new RoleAssignError();

    await this.assertEmailFree(dto.email, chainId);
    const passwordHash = await this.passwords.hash(dto.password);

    return this.db.transaction(async (tx) => {
      const user = await this.insertUser(tx, {
        chainId,
        email: dto.email,
        name: dto.name,
        role: dto.role,
        passwordHash,
      });
      await tx
        .insert(userVenues)
        .values(dto.venueIds.map((venueId) => ({ userId: user.id, venueId })));
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        action: 'USER_CREATE',
        targetType: 'user',
        targetId: user.id,
      });
      return user;
    });
  }

  /**
   * Scoped staff list. Visibility = venue-scope OVERLAP: a
   * CHAIN_OWNER sees every account of the chain (including chain owners and
   * offboarded accounts with no assignments); a VENUE_OWNER sees accounts with
   * at least one active assignment on one of THEIR venues — but each visible
   * account carries ALL its active assignments (same chain — transparency, so
   * the A+B+C worker case reads honestly). Authority to EDIT is decided per
   * venue at write time, never by this list.
   */
  async list(actor: StaffPrincipal): Promise<StaffListItem[]> {
    const ids = await this.visibleUserIds(actor);
    if (ids.length === 0) return [];
    return this.staffListItems(ids, actor.userId);
  }

  /**
   * Staff update: name fix and/or replace-assignments WITHIN the actor's
   * authority. The agreed model: the venue set is the desired set over venues
   * the actor controls; assignments on venues outside the actor's reach stay
   * untouched (the owner of C never edits A or B). Every requested venue is
   * authorized individually via canAssignRole against its REAL chain. The
   * name is editable by anyone who may manage the target
   * (managers fix typos). Idempotent — a no-change request writes no audit row.
   */
  async update(
    actor: StaffPrincipal,
    targetId: string,
    dto: StaffUpdateRequest,
  ): Promise<StaffListItem> {
    // SELF: name and photo are yours to fix; assignments are NOT (an owner
    // must never lock themselves out of the panel).
    if (targetId === actor.userId) {
      if (dto.venueIds !== undefined) {
        throw new RoleAssignError('SELF_MANAGEMENT');
      }
      return this.updateSelfProfile(actor, dto);
    }

    const target = await this.loadManagedTarget(actor, targetId);

    let removed: string[] = [];
    let added: string[] = [];
    if (dto.venueIds !== undefined) {
      // Authorize every requested venue against its real chain (missing or
      // soft-deleted venues never come back, so they fail authorization), and
      // pin every venue to the TARGET's chain — a user belongs to one chain,
      // which canAssignRole alone would not enforce for an ADMIN actor.
      const requested = [...new Set(dto.venueIds)];
      const rows = await this.db
        .select({ id: venues.id, chainId: venues.chainId })
        .from(venues)
        .where(and(inArray(venues.id, requested), notDeleted(venues)));
      const chainById = new Map(rows.map((v) => [v.id, v.chainId]));
      for (const venueId of requested) {
        const venueChainId = chainById.get(venueId);
        if (
          venueChainId === undefined ||
          venueChainId !== target.chainId ||
          !canAssignRole(actor.ctx, target.role, {
            chainId: venueChainId,
            venueId,
          })
        ) {
          throw new RoleAssignError();
        }
      }

      const authority = new Set(
        await accessibleVenueIds(this.db, actor.userId),
      );
      const current = new Set(target.assignedVenueIds);
      const desired = new Set(requested);
      removed = target.assignedVenueIds.filter(
        (id) => authority.has(id) && !desired.has(id),
      );
      added = requested.filter((id) => !current.has(id));
    }

    const renamed = dto.name !== undefined && dto.name !== target.name;

    // Avatar: a fresh key is verified (type/size/dimensions + namespace) BEFORE
    // anything is persisted; the superseded object is deleted after the commit.
    const avatarChanged =
      dto.avatarKey !== undefined && dto.avatarKey !== target.avatarKey;
    if (
      avatarChanged &&
      dto.avatarKey !== null &&
      dto.avatarKey !== undefined
    ) {
      await this.storage.verifyUpload(
        dto.avatarKey,
        AVATAR_CONSTRAINTS,
        targetId,
      );
    }

    if (removed.length > 0 || added.length > 0 || renamed || avatarChanged) {
      await this.db.transaction(async (tx) => {
        await this.softDeleteAssignments(tx, targetId, removed);
        if (added.length > 0) {
          await tx
            .insert(userVenues)
            .values(added.map((venueId) => ({ userId: targetId, venueId })))
            // A concurrent re-add hitting the partial unique index must not
            // abort the transaction — DO NOTHING keeps the write idempotent.
            .onConflictDoNothing();
        }
        if (renamed || avatarChanged) {
          await tx
            .update(users)
            .set({
              ...(renamed && dto.name !== undefined ? { name: dto.name } : {}),
              ...(avatarChanged ? { avatarKey: dto.avatarKey ?? null } : {}),
            })
            .where(and(eq(users.id, targetId), notDeleted(users)));
        }
        await this.audit.record(tx, {
          actorUserId: actor.userId,
          action: 'USER_UPDATE',
          targetType: 'user',
          targetId,
          payload: { added, removed, renamed, avatarChanged },
        });
      });
      // No orphans: the replaced/cleared object goes away AFTER the commit.
      if (avatarChanged && target.avatarKey) {
        await this.deleteAvatarObject(target.avatarKey, targetId);
      }
      this.logger.info(
        { action: 'USER_UPDATE', actorUserId: actor.userId, targetId },
        'staff account updated',
      );
    }

    const [item] = await this.staffListItems([targetId], actor.userId);
    if (!item) throw new NotFoundException();
    return item;
  }

  /** Presigned upload target for the target's profile photo (same authority as update; self allowed). */
  async requestAvatarUploadUrl(
    actor: StaffPrincipal,
    targetId: string,
    dto: { contentType: string; ext: string },
  ): Promise<UploadTargetResponse> {
    if (targetId !== actor.userId) {
      await this.loadManagedTarget(actor, targetId);
    }
    return this.storage.createUploadTarget(dto, AVATAR_CONSTRAINTS, targetId);
  }

  /**
   * Self-only profile edit (PATCH /users/me): delegates to the same self logic
   * as the `:id` self branch, with the actor as the target. No id parameter →
   * zero IDOR surface; venueIds isn't expressible on the self schema.
   */
  async updateMe(
    actor: StaffPrincipal,
    dto: SelfProfileUpdateRequest,
  ): Promise<StaffListItem> {
    return this.updateSelfProfile(actor, dto);
  }

  /** Self-only presigned avatar upload target — delegates to the shared avatar
   *  path with the actor as its own target (the self branch skips loadManagedTarget). */
  async requestMyAvatarUploadUrl(
    actor: StaffPrincipal,
    dto: { contentType: string; ext: string },
  ): Promise<UploadTargetResponse> {
    return this.requestAvatarUploadUrl(actor, actor.userId, dto);
  }

  /** Self profile edit: name + photo only, any staff role (incl. chain owner). */
  private async updateSelfProfile(
    actor: StaffPrincipal,
    dto: SelfProfileUpdateRequest,
  ): Promise<StaffListItem> {
    const [self] = await this.db
      .select({ name: users.name, avatarKey: users.avatarKey })
      .from(users)
      .where(and(eq(users.id, actor.userId), notDeleted(users)));
    if (!self) throw new NotFoundException();

    const renamed = dto.name !== undefined && dto.name !== self.name;
    const avatarChanged =
      dto.avatarKey !== undefined && dto.avatarKey !== self.avatarKey;
    if (avatarChanged && dto.avatarKey != null) {
      await this.storage.verifyUpload(
        dto.avatarKey,
        AVATAR_CONSTRAINTS,
        actor.userId,
      );
    }

    if (renamed || avatarChanged) {
      await this.db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({
            ...(renamed && dto.name !== undefined ? { name: dto.name } : {}),
            ...(avatarChanged ? { avatarKey: dto.avatarKey ?? null } : {}),
          })
          .where(and(eq(users.id, actor.userId), notDeleted(users)));
        await this.audit.record(tx, {
          actorUserId: actor.userId,
          action: 'USER_UPDATE',
          targetType: 'user',
          targetId: actor.userId,
          payload: { added: [], removed: [], renamed, avatarChanged },
        });
      });
      if (avatarChanged && self.avatarKey) {
        await this.deleteAvatarObject(self.avatarKey, actor.userId);
      }
      this.logger.info(
        {
          action: 'USER_UPDATE',
          actorUserId: actor.userId,
          targetId: actor.userId,
        },
        'staff self-profile updated',
      );
    }

    const [item] = await this.staffListItems([actor.userId], actor.userId);
    if (!item) throw new NotFoundException();
    return item;
  }

  /** Best-effort object cleanup AFTER a committed DB change — failures are loud, never fatal. */
  private async deleteAvatarObject(
    key: string,
    ownerId: string,
  ): Promise<void> {
    try {
      await this.storage.deleteObject(key, AVATAR_CONSTRAINTS, ownerId);
    } catch (error) {
      this.logger.error(
        { op: 'avatarCleanup', key, error: safeError(error) },
        'avatar object cleanup failed — orphan left in storage',
      );
    }
  }

  /**
   * Offboard: soft-delete the target's assignments on venues within the
   * actor's authority — the ACCOUNT survives (email stays reserved, history
   * intact); a CHAIN_OWNER removes everything, the owner of C removes only C.
   * Idempotent: nothing left to remove → success without side effects.
   */
  async offboard(actor: StaffPrincipal, targetId: string): Promise<void> {
    const target = await this.loadManagedTarget(actor, targetId);
    const authority = new Set(await accessibleVenueIds(this.db, actor.userId));
    const removed = target.assignedVenueIds.filter((id) => authority.has(id));
    if (removed.length === 0) return;

    await this.db.transaction(async (tx) => {
      await this.softDeleteAssignments(tx, targetId, removed);
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        action: 'USER_OFFBOARD',
        targetType: 'user',
        targetId,
        payload: { removed },
      });
    });
    this.logger.info(
      { action: 'USER_OFFBOARD', actorUserId: actor.userId, targetId },
      'staff offboarded',
    );
  }

  /**
   * Remove the account from the chain (worker rotation across chains):
   * soft-delete every active assignment AND the user row in one transaction —
   * the partial unique index frees the email for the next employer the same
   * instant, while reservations/billing/audit history stay attached to the
   * (soft-deleted) account. Authority: full authority over EVERY active
   * assignment; an account with NO assignments ("on the bench") is deletable
   * only by chain-level actors — a venue owner never purges chain-mates'
   * idle people.
   */
  async remove(actor: StaffPrincipal, targetId: string): Promise<void> {
    const target = await this.loadManagedTarget(actor, targetId);
    const chainLevelActor =
      actor.ctx.role === 'ADMIN' || actor.ctx.role === 'CHAIN_OWNER';

    if (target.assignedVenueIds.length === 0) {
      if (!chainLevelActor) throw new RoleAssignError();
    } else {
      const authority = new Set(
        await accessibleVenueIds(this.db, actor.userId),
      );
      if (!target.assignedVenueIds.every((id) => authority.has(id))) {
        throw new RoleAssignError();
      }
    }

    await this.db.transaction(async (tx) => {
      await this.softDeleteAssignments(tx, targetId, target.assignedVenueIds);
      await tx
        .update(users)
        .set({ deletedAt: new Date() })
        .where(and(eq(users.id, targetId), notDeleted(users)));
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        action: 'USER_DELETE',
        targetType: 'user',
        targetId,
        payload: { removed: target.assignedVenueIds },
      });
    });
    // The account is gone — its photo must not survive it (no orphans).
    if (target.avatarKey) {
      await this.deleteAvatarObject(target.avatarKey, targetId);
    }
    this.logger.info(
      { action: 'USER_DELETE', actorUserId: actor.userId, targetId },
      'staff account removed from chain',
    );
  }

  /**
   * Resolve a management target or refuse: invisible (missing, soft-deleted,
   * or another chain) → 404 by the resource-scoping convention; self-management
   * → 403; a chain-level role (no assignments to manage) → 403 for chain-level
   * actors, 404 for venue actors (chain owners never appear in their list).
   */
  private async loadManagedTarget(
    actor: StaffPrincipal,
    targetId: string,
  ): Promise<{
    chainId: string;
    role: StaffRole;
    name: string;
    avatarKey: string | null;
    assignedVenueIds: string[];
  }> {
    const [target] = await this.db
      .select({
        id: users.id,
        chainId: users.chainId,
        role: users.role,
        name: users.name,
        avatarKey: users.avatarKey,
      })
      .from(users)
      .where(and(eq(users.id, targetId), notDeleted(users)));
    if (!target) throw new NotFoundException();

    const assignments = await this.db
      .select({ venueId: userVenues.venueId })
      .from(userVenues)
      .where(and(eq(userVenues.userId, targetId), notDeleted(userVenues)));
    const assignedVenueIds = assignments.map((a) => a.venueId);

    const ctx = actor.ctx;
    if (ctx.role === 'CHAIN_OWNER' && target.chainId !== ctx.chainId) {
      throw new NotFoundException();
    }
    if (ctx.role === 'VENUE_OWNER' || ctx.role === 'VENUE_STAFF') {
      // Chain-wide visibility (worker rotation): any venue-level account of
      // the actor's own chain is a valid target; authority is decided per
      // venue at write time. Cross-chain and chain-level stay invisible.
      const actorChainId = await this.chainIdOf(actor.userId);
      if (target.chainId === null || target.chainId !== actorChainId) {
        throw new NotFoundException();
      }
      if (target.role !== 'VENUE_OWNER' && target.role !== 'VENUE_STAFF') {
        throw new NotFoundException();
      }
    }

    if (targetId === actor.userId) {
      throw new RoleAssignError('SELF_MANAGEMENT');
    }
    if (target.role !== 'VENUE_OWNER' && target.role !== 'VENUE_STAFF') {
      // Chain-level accounts carry no venue assignments — nothing to manage.
      throw new RoleAssignError();
    }
    if (!target.chainId) throw new RoleAssignError();
    return {
      chainId: target.chainId,
      role: target.role,
      name: target.name,
      avatarKey: target.avatarKey,
      assignedVenueIds,
    };
  }

  /** The actor's own chain, from the live row (venue principals carry none). */
  private async chainIdOf(userId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ chainId: users.chainId })
      .from(users)
      .where(and(eq(users.id, userId), notDeleted(users)));
    return row?.chainId ?? null;
  }

  /** The user ids the actor's staff list may contain (see list()). */
  private async visibleUserIds(actor: StaffPrincipal): Promise<string[]> {
    const ctx = actor.ctx;
    if (ctx.role === 'ADMIN') {
      const rows = await this.db
        .select({ id: users.id })
        .from(users)
        .where(notDeleted(users));
      return rows.map((r) => r.id);
    }
    if (ctx.role === 'CHAIN_OWNER') {
      const rows = await this.db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.chainId, ctx.chainId), notDeleted(users)));
      return rows.map((r) => r.id);
    }
    // Venue owners see EVERY venue-level account of their chain (worker
    // rotation: the owner of C must find the A+B worker to extend them to C).
    // Chain owners stay out of this list — nothing there is manageable.
    const actorChainId = await this.chainIdOf(actor.userId);
    if (actorChainId === null) return [];
    const rows = await this.db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.chainId, actorChainId),
          inArray(users.role, ['VENUE_OWNER', 'VENUE_STAFF']),
          notDeleted(users),
        ),
      );
    return rows.map((r) => r.id);
  }

  /**
   * Assemble whitelisted list items (name-sorted) with ALL active assignments.
   * `manageable` mirrors loadManagedTarget for an already-visible row: never
   * the actor itself, never a chain-level account.
   */
  private async staffListItems(
    userIds: string[],
    actorId: string,
  ): Promise<StaffListItem[]> {
    const accounts = await this.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        avatarKey: users.avatarKey,
      })
      .from(users)
      .where(and(inArray(users.id, userIds), notDeleted(users)))
      .orderBy(asc(users.name));
    const assignments = await this.db
      .select({ userId: userVenues.userId, id: venues.id, name: venues.name })
      .from(userVenues)
      .innerJoin(venues, eq(userVenues.venueId, venues.id))
      .where(
        and(
          inArray(userVenues.userId, userIds),
          notDeleted(userVenues),
          notDeleted(venues),
        ),
      )
      .orderBy(asc(venues.name));
    const venuesByUser = new Map<string, Array<{ id: string; name: string }>>();
    for (const a of assignments) {
      const list = venuesByUser.get(a.userId) ?? [];
      list.push({ id: a.id, name: a.name });
      venuesByUser.set(a.userId, list);
    }
    return Promise.all(
      accounts.map(async ({ avatarKey, ...u }) => ({
        ...u,
        venues: venuesByUser.get(u.id) ?? [],
        avatarUrl: avatarKey ? await this.avatarUrlOf(avatarKey) : null,
        manageable:
          u.id !== actorId &&
          (u.role === 'VENUE_OWNER' || u.role === 'VENUE_STAFF'),
      })),
    );
  }

  /** Short-lived presigned GET for display; a presign hiccup degrades to initials. */
  private async avatarUrlOf(key: string): Promise<string | null> {
    try {
      return (await this.storage.getDownloadUrl(key)).url;
    } catch (error) {
      this.logger.error(
        { op: 'avatarPresign', key, error: safeError(error) },
        'avatar presign failed — falling back to initials',
      );
      return null;
    }
  }

  private async softDeleteAssignments(
    tx: DbExecutor,
    userId: string,
    venueIds: string[],
  ): Promise<void> {
    if (venueIds.length === 0) return;
    await tx
      .update(userVenues)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(userVenues.userId, userId),
          inArray(userVenues.venueId, venueIds),
          notDeleted(userVenues),
        ),
      );
  }

  /**
   * Live-email uniqueness with the rotation-aware reason: a clash inside the
   * TARGET chain means "this person already exists here — assign, don't
   * re-create"; anything else stays the opaque EMAIL_TAKEN (no cross-chain
   * existence details beyond what the unique constraint already implies).
   */
  private async assertEmailFree(
    email: string,
    chainId: string | null,
  ): Promise<void> {
    const [clash] = await this.db
      .select({ id: users.id, chainId: users.chainId })
      .from(users)
      .where(and(eq(users.email, email), notDeleted(users)));
    if (!clash) return;
    if (chainId !== null && clash.chainId === chainId) {
      throw new OnboardingConflictError('EMAIL_TAKEN_IN_CHAIN');
    }
    throw new OnboardingConflictError('EMAIL_TAKEN');
  }

  private async insertUser(
    tx: DbExecutor,
    values: {
      chainId: string | null;
      email: string;
      name: string;
      role: StaffRole;
      passwordHash: string;
    },
  ): Promise<typeof users.$inferSelect> {
    const [user] = await tx
      .insert(users)
      // Staff creation carries a caller-chosen password, so the password
      // is "set" at creation — unlike the chain-owner invite flow, where
      // passwordSetAt stays NULL until the invite completes.
      .values({ ...values, passwordSetAt: new Date() })
      .returning();
    if (!user) throw new Error('user insert returned no row');
    return user;
  }
}
