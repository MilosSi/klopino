import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  VenueNoteCreateRequest,
  VenueNoteListQuery,
  VenueNotePage,
  VenueNoteResponse,
  VenueNoteUpdateRequest,
} from '@so/contracts';
import { type DbExecutor } from '@so/db/client';
import { users, venueNoteVenues, venueNotes, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  assertNever,
  belgradeDateISO,
  belgradeWindowToUtc,
  canAccessVenue,
  canCreateNote,
  canDeleteNote,
  canEditNote,
  isNoteDateWritable,
  type StaffRole,
} from '@so/domain';
import {
  and,
  asc,
  countDistinct,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lt,
  lte,
  or,
  type SQL,
} from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { AuditService } from '../audit/audit.service';
import type { StaffPrincipal } from '../auth/principal';
import { accessibleVenueIds } from '../staff/access';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { VenueNoteError } from './note.errors';

/** A note's identity for the pure permission predicates. */
interface NoteRef {
  readonly id: string;
  readonly chainId: string;
  readonly authorId: string;
  readonly noteDate: string;
  readonly body: string;
}

/** One assembled note row before its target-venue set is attached. */
interface NoteRow {
  readonly id: string;
  readonly body: string;
  readonly noteDate: string;
  readonly chainId: string;
  readonly authorId: string;
  readonly authorName: string;
  readonly authorRole: StaffRole;
  readonly createdAt: Date;
}

/** Calendar-day arithmetic on an ISO date string (never ±24h wall-time math). */
function shiftDayISO(dayISO: string, delta: number): string {
  const shifted = new Date(`${dayISO}T12:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + delta);
  return shifted.toISOString().slice(0, 10);
}

/**
 * Venue notes ("Napomene"). Owners (chain/venue) author
 * day-bound messages for the shift; staff only read them on the Danas strip.
 * ONE note row targets many venues (join table) — an edit applies everywhere at
 * once. Two invariants hold everywhere below:
 *  - Visibility FIRST, then authority: a note the actor cannot SEE (out of
 *    scope, foreign chain, or soft-deleted) is a 404 (NotFoundException); only a
 *    note already visible can yield a 403 (VenueNoteError('FORBIDDEN')).
 *  - Rules travel as data: canEdit/canDelete are computed server-side per note,
 *    never re-derived by the web.
 */
@Injectable()
export class NoteService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly audit: AuditService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(NoteService.name);
  }

  /** The Danas strip for one venue (default date = today, Belgrade). */
  async listForVenue(
    actor: StaffPrincipal,
    venueId: string,
    dateISO?: string,
  ): Promise<VenueNoteResponse[]> {
    const scope = await accessibleVenueIds(this.db, actor.userId);
    if (!scope.includes(venueId)) throw new NotFoundException();
    const day = dateISO ?? belgradeDateISO(new Date());
    return this.buildResponses(actor, [venueId], { from: day, to: day });
  }

  /**
   * Management list / history report across the actor's scope — a paginated
   * envelope driven entirely by the query (noteDate + createdAt-day ranges +
   * free-text search, server-side sort, LIMIT/OFFSET + an unpaged total).
   */
  async listForScope(
    actor: StaffPrincipal,
    query: VenueNoteListQuery,
  ): Promise<VenueNotePage> {
    const scope = await accessibleVenueIds(this.db, actor.userId);
    if (query.venueId !== undefined && !scope.includes(query.venueId)) {
      throw new NotFoundException();
    }
    const venueIds = query.venueId !== undefined ? [query.venueId] : scope;
    if (venueIds.length === 0) return { items: [], total: 0 };
    return this.queryPage(actor, venueIds, query);
  }

  async create(
    actor: StaffPrincipal,
    dto: VenueNoteCreateRequest,
  ): Promise<VenueNoteResponse> {
    if (!canCreateNote(actor.ctx)) throw new VenueNoteError('FORBIDDEN');
    if (!isNoteDateWritable(dto.noteDate, new Date())) {
      throw new VenueNoteError('DATE_IN_PAST');
    }
    const venueIds = [...new Set(dto.venueIds)];
    const targets = await this.loadTargetVenues(actor, venueIds);
    // All targets share the actor's chain (canAccessVenue guarantees it), so the
    // first target's chain is the note's chain.
    const chainId = targets[0]?.chainId;
    if (!chainId) throw new NotFoundException();

    const noteId = await this.db.transaction(async (tx) => {
      const [note] = await tx
        .insert(venueNotes)
        .values({
          chainId,
          authorId: actor.userId,
          noteDate: dto.noteDate,
          body: dto.body,
        })
        .returning({ id: venueNotes.id });
      if (!note) throw new Error('venue note insert returned no row');
      await tx
        .insert(venueNoteVenues)
        .values(venueIds.map((venueId) => ({ noteId: note.id, venueId })));
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        action: 'NOTE_CREATE',
        targetType: 'venue_note',
        targetId: note.id,
        payload: { noteDate: dto.noteDate, venueIds, body: dto.body },
      });
      return note.id;
    });
    this.logger.info(
      { action: 'NOTE_CREATE', actorUserId: actor.userId, targetId: noteId },
      'venue note created',
    );
    return this.getOne(actor, noteId);
  }

  async update(
    actor: StaffPrincipal,
    noteId: string,
    dto: VenueNoteUpdateRequest,
  ): Promise<VenueNoteResponse> {
    const note = await this.loadVisibleNote(actor, noteId);
    if (!canEditNote(actor.userId, actor.ctx, note)) {
      throw new VenueNoteError('FORBIDDEN');
    }
    const now = new Date();
    // A note that has already slipped into the past is frozen — no field moves.
    if (!isNoteDateWritable(note.noteDate, now)) {
      throw new VenueNoteError('DATE_IN_PAST');
    }
    if (dto.noteDate !== undefined && !isNoteDateWritable(dto.noteDate, now)) {
      throw new VenueNoteError('DATE_IN_PAST');
    }
    const nextVenueIds =
      dto.venueIds !== undefined ? [...new Set(dto.venueIds)] : undefined;
    if (nextVenueIds !== undefined) {
      await this.loadTargetVenues(actor, nextVenueIds);
    }

    await this.db.transaction(async (tx) => {
      if (dto.body !== undefined || dto.noteDate !== undefined) {
        await tx
          .update(venueNotes)
          .set({
            ...(dto.body !== undefined ? { body: dto.body } : {}),
            ...(dto.noteDate !== undefined ? { noteDate: dto.noteDate } : {}),
          })
          .where(and(eq(venueNotes.id, noteId), notDeleted(venueNotes)));
      }
      if (nextVenueIds !== undefined) {
        await this.retarget(tx, noteId, nextVenueIds);
      }
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        action: 'NOTE_UPDATE',
        targetType: 'venue_note',
        targetId: noteId,
        payload: {
          ...(dto.body !== undefined ? { body: dto.body } : {}),
          ...(dto.noteDate !== undefined ? { noteDate: dto.noteDate } : {}),
          ...(nextVenueIds !== undefined ? { venueIds: nextVenueIds } : {}),
        },
      });
    });
    this.logger.info(
      { action: 'NOTE_UPDATE', actorUserId: actor.userId, targetId: noteId },
      'venue note updated',
    );
    return this.getOne(actor, noteId);
  }

  async remove(actor: StaffPrincipal, noteId: string): Promise<void> {
    const note = await this.loadVisibleNote(actor, noteId);
    if (!canDeleteNote(actor.userId, actor.ctx, note)) {
      throw new VenueNoteError('FORBIDDEN');
    }
    await this.db.transaction(async (tx) => {
      await tx
        .update(venueNotes)
        .set({ deletedAt: new Date() })
        .where(and(eq(venueNotes.id, noteId), notDeleted(venueNotes)));
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        action: 'NOTE_DELETE',
        targetType: 'venue_note',
        targetId: noteId,
        payload: { body: note.body, noteDate: note.noteDate },
      });
    });
    this.logger.info(
      { action: 'NOTE_DELETE', actorUserId: actor.userId, targetId: noteId },
      'venue note deleted',
    );
  }

  /**
   * Every requested target must exist and be reachable by the actor; anything
   * missing/soft-deleted/out-of-scope is a 404 (never a partial write).
   */
  private async loadTargetVenues(
    actor: StaffPrincipal,
    venueIds: string[],
  ): Promise<Array<{ id: string; chainId: string }>> {
    const rows = await this.db
      .select({ id: venues.id, chainId: venues.chainId })
      .from(venues)
      .where(and(inArray(venues.id, venueIds), notDeleted(venues)));
    if (rows.length !== new Set(venueIds).size) {
      throw new NotFoundException();
    }
    for (const venue of rows) {
      if (!canAccessVenue(actor.ctx, venue)) throw new NotFoundException();
    }
    // Defense against corrupt cross-chain assignments minting a mixed-chain note.
    if (new Set(rows.map((venue) => venue.chainId)).size > 1) {
      throw new NotFoundException();
    }
    return rows;
  }

  /** Load a note the actor may SEE, or 404 — the visibility gate before authority. */
  private async loadVisibleNote(
    actor: StaffPrincipal,
    noteId: string,
  ): Promise<NoteRef> {
    const [note] = await this.db
      .select({
        id: venueNotes.id,
        chainId: venueNotes.chainId,
        authorId: venueNotes.authorId,
        noteDate: venueNotes.noteDate,
        body: venueNotes.body,
      })
      .from(venueNotes)
      .where(and(eq(venueNotes.id, noteId), notDeleted(venueNotes)));
    if (!note) throw new NotFoundException();

    const scope = new Set(await accessibleVenueIds(this.db, actor.userId));
    const links = await this.db
      .select({ venueId: venueNoteVenues.venueId })
      .from(venueNoteVenues)
      .where(
        and(eq(venueNoteVenues.noteId, noteId), notDeleted(venueNoteVenues)),
      );
    if (!links.some((l) => scope.has(l.venueId))) {
      throw new NotFoundException();
    }
    return note;
  }

  /** Retarget a note's venues: soft-delete removed links, insert added — never a hard DELETE. */
  private async retarget(
    tx: DbExecutor,
    noteId: string,
    nextVenueIds: string[],
  ): Promise<void> {
    const current = await tx
      .select({ venueId: venueNoteVenues.venueId })
      .from(venueNoteVenues)
      .where(
        and(eq(venueNoteVenues.noteId, noteId), notDeleted(venueNoteVenues)),
      );
    const currentSet = new Set(current.map((c) => c.venueId));
    const nextSet = new Set(nextVenueIds);
    const removed = [...currentSet].filter((id) => !nextSet.has(id));
    const added = nextVenueIds.filter((id) => !currentSet.has(id));

    if (removed.length > 0) {
      await tx
        .update(venueNoteVenues)
        .set({ deletedAt: new Date() })
        .where(
          and(
            eq(venueNoteVenues.noteId, noteId),
            inArray(venueNoteVenues.venueId, removed),
            notDeleted(venueNoteVenues),
          ),
        );
    }
    if (added.length > 0) {
      await tx
        .insert(venueNoteVenues)
        .values(added.map((venueId) => ({ noteId, venueId })))
        // A concurrent re-add racing the partial unique index must not abort.
        .onConflictDoNothing();
    }
  }

  /** One note resolved over the actor's full scope, or 404. */
  private async getOne(
    actor: StaffPrincipal,
    noteId: string,
  ): Promise<VenueNoteResponse> {
    const scope = await accessibleVenueIds(this.db, actor.userId);
    const [note] = await this.buildResponses(actor, scope, { noteId });
    if (!note) throw new NotFoundException();
    return note;
  }

  /**
   * The unpaged, newest-first assembly used by the Danas strip (single day) and
   * getOne (single note). Callers here expect a plain array — pagination lives
   * only in queryPage/listForScope.
   */
  private async buildResponses(
    actor: StaffPrincipal,
    venueIds: string[],
    filter: { from?: string; to?: string; noteId?: string },
  ): Promise<VenueNoteResponse[]> {
    if (venueIds.length === 0) return [];

    const conditions = [
      notDeleted(venueNotes),
      inArray(venueNoteVenues.venueId, venueIds),
    ];
    if (filter.noteId !== undefined) {
      conditions.push(eq(venueNotes.id, filter.noteId));
    }
    if (filter.from !== undefined) {
      conditions.push(gte(venueNotes.noteDate, filter.from));
    }
    if (filter.to !== undefined) {
      conditions.push(lte(venueNotes.noteDate, filter.to));
    }

    const rows = await this.noteRowQuery(conditions).orderBy(
      desc(venueNotes.noteDate),
      desc(venueNotes.id),
    );
    return this.mapRows(actor, rows);
  }

  /**
   * The report path: WHERE (scope + noteDate range + createdAt-day range +
   * free-text search) → ORDER BY → LIMIT/OFFSET, plus an unpaged COUNT of the
   * matching notes. Returns the paginated envelope.
   */
  private async queryPage(
    actor: StaffPrincipal,
    venueIds: string[],
    query: VenueNoteListQuery,
  ): Promise<VenueNotePage> {
    const conditions: SQL[] = [
      notDeleted(venueNotes),
      inArray(venueNoteVenues.venueId, venueIds),
    ];
    if (query.from !== undefined) {
      conditions.push(gte(venueNotes.noteDate, query.from));
    }
    if (query.to !== undefined) {
      conditions.push(lte(venueNotes.noteDate, query.to));
    }
    // createdAt filter is by Belgrade calendar day, inclusive: from = start of
    // that Belgrade day; to = exclusive start of the NEXT Belgrade day.
    if (query.createdFrom !== undefined) {
      conditions.push(
        gte(
          venueNotes.createdAt,
          belgradeWindowToUtc(query.createdFrom, '00:00'),
        ),
      );
    }
    if (query.createdTo !== undefined) {
      conditions.push(
        lt(
          venueNotes.createdAt,
          belgradeWindowToUtc(shiftDayISO(query.createdTo, 1), '00:00'),
        ),
      );
    }
    if (query.search) {
      const pattern = `%${query.search}%`;
      // `or` never returns undefined for a non-empty arg list.
      conditions.push(
        or(ilike(venueNotes.body, pattern), ilike(users.name, pattern)) as SQL,
      );
    }

    // The join fans out one row per (note, target-venue link); the note count is
    // therefore over DISTINCT ids.
    const [totalRow] = await this.db
      .select({ total: countDistinct(venueNotes.id) })
      .from(venueNotes)
      .innerJoin(
        venueNoteVenues,
        and(
          eq(venueNoteVenues.noteId, venueNotes.id),
          notDeleted(venueNoteVenues),
        ),
      )
      .innerJoin(users, eq(users.id, venueNotes.authorId))
      .where(and(...conditions));
    const total = totalRow?.total ?? 0;
    if (total === 0) return { items: [], total: 0 };

    // Every ORDER BY column is present in the DISTINCT projection (id, noteDate,
    // createdAt, authorName), so DISTINCT + ORDER BY does not fight here.
    // Exhaustive over the sort enum: a 4th value must break compilation here
    // (assertNever), never silently fall back to noteDate.
    const sortCol = (() => {
      switch (query.sort) {
        case 'noteDate':
          return venueNotes.noteDate;
        case 'createdAt':
          return venueNotes.createdAt;
        case 'author':
          return users.name;
        default:
          return assertNever(query.sort);
      }
    })();
    const primary = query.dir === 'asc' ? asc(sortCol) : desc(sortCol);

    const rows = await this.noteRowQuery(conditions)
      .orderBy(primary, desc(venueNotes.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    return { items: await this.mapRows(actor, rows), total };
  }

  /** The shared DISTINCT note-row selection over the scoped join (no order/limit). */
  private noteRowQuery(conditions: SQL[]) {
    return (
      this.db
        .selectDistinct({
          id: venueNotes.id,
          body: venueNotes.body,
          noteDate: venueNotes.noteDate,
          chainId: venueNotes.chainId,
          authorId: venueNotes.authorId,
          authorName: users.name,
          authorRole: users.role,
          createdAt: venueNotes.createdAt,
        })
        .from(venueNotes)
        .innerJoin(
          venueNoteVenues,
          and(
            eq(venueNoteVenues.noteId, venueNotes.id),
            notDeleted(venueNoteVenues),
          ),
        )
        // Author join deliberately does NOT filter soft-deleted users: an
        // offboarded author's note must still render on the strip.
        .innerJoin(users, eq(users.id, venueNotes.authorId))
        .where(and(...conditions))
    );
  }

  /**
   * Attach each note's FULL target set (same-chain transparency — a reader sees
   * every venue a note targets, even ones outside their own assignments) and
   * compute canEdit/canDelete per note from the pure predicates.
   */
  private async mapRows(
    actor: StaffPrincipal,
    rows: NoteRow[],
  ): Promise<VenueNoteResponse[]> {
    if (rows.length === 0) return [];

    const noteIds = rows.map((r) => r.id);
    const targets = await this.db
      .select({
        noteId: venueNoteVenues.noteId,
        id: venues.id,
        name: venues.name,
      })
      .from(venueNoteVenues)
      .innerJoin(venues, eq(venues.id, venueNoteVenues.venueId))
      .where(
        and(
          inArray(venueNoteVenues.noteId, noteIds),
          notDeleted(venueNoteVenues),
          notDeleted(venues),
        ),
      )
      .orderBy(asc(venues.name));
    const venuesByNote = new Map<string, Array<{ id: string; name: string }>>();
    for (const t of targets) {
      const list = venuesByNote.get(t.noteId) ?? [];
      list.push({ id: t.id, name: t.name });
      venuesByNote.set(t.noteId, list);
    }

    const now = new Date();
    return rows.map((r) => {
      const ref = { authorId: r.authorId, chainId: r.chainId };
      return {
        id: r.id,
        body: r.body,
        noteDate: r.noteDate,
        venues: venuesByNote.get(r.id) ?? [],
        author: { id: r.authorId, name: r.authorName, role: r.authorRole },
        // A past-dated note is frozen server-side (update() enforces the same
        // date rule), so canEdit must reflect it here too — never true for a
        // note that would 400 on PATCH.
        canEdit:
          canEditNote(actor.userId, actor.ctx, ref) &&
          isNoteDateWritable(r.noteDate, now),
        canDelete: canDeleteNote(actor.userId, actor.ctx, ref),
        createdAt: r.createdAt.toISOString(),
      };
    });
  }
}
