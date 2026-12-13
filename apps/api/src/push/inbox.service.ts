import { Inject, Injectable } from '@nestjs/common';
import {
  PUSH_KINDS,
  type BuyerNotification,
  type PushKind,
} from '@so/contracts';
import { buyers, pushEvents } from '@so/db/schema';
import { and, desc, eq, gt, isNotNull, isNull } from 'drizzle-orm';
import { DB_CLIENT, type DbClient } from '../db/db.module';

/** The inbox never grows unbounded on screen — pilot-scale cap. */
const INBOX_LIMIT = 50;
/** Operational notifications go stale fast — the inbox shows two weeks;
 * the ledger itself keeps everything for dedup. */
const INBOX_WINDOW_DAYS = 14;

@Injectable()
export class InboxService {
  constructor(@Inject(DB_CLIENT) private readonly db: DbClient) {}

  /**
   * The buyer's in-app notifications — straight from the send ledger (newest
   * first). `seen` derives from the buyer's watermark; rows predating the
   * inbox (no stored copy) are skipped.
   */
  async listMine(buyerId: string): Promise<BuyerNotification[]> {
    const [buyer] = await this.db
      .select({ seenAt: buyers.notificationsSeenAt })
      .from(buyers)
      .where(eq(buyers.id, buyerId));
    const seenAt = buyer?.seenAt ?? null;

    const rows = await this.db
      .select({
        id: pushEvents.id,
        kind: pushEvents.kind,
        subjectId: pushEvents.subjectId,
        title: pushEvents.title,
        body: pushEvents.body,
        createdAt: pushEvents.createdAt,
      })
      .from(pushEvents)
      .where(
        and(
          eq(pushEvents.buyerId, buyerId),
          isNotNull(pushEvents.title),
          isNull(pushEvents.deletedAt),
          gt(
            pushEvents.createdAt,
            new Date(Date.now() - INBOX_WINDOW_DAYS * 86_400_000),
          ),
        ),
      )
      .orderBy(desc(pushEvents.createdAt))
      .limit(INBOX_LIMIT);

    return rows.flatMap((row) => {
      // kind is a text column; a row with an unknown kind (future removal)
      // must not break the whole list — skip it.
      if (!(PUSH_KINDS as readonly string[]).includes(row.kind)) return [];
      return [
        {
          id: row.id,
          kind: row.kind as PushKind,
          subjectId: row.subjectId,
          title: row.title ?? '',
          body: row.body ?? '',
          createdAt: row.createdAt,
          seen: seenAt !== null && row.createdAt.getTime() <= seenAt.getTime(),
        },
      ];
    });
  }

  /** Stamp the watermark: everything sent up to now counts as seen. */
  async markSeen(buyerId: string, now: Date = new Date()): Promise<void> {
    await this.db
      .update(buyers)
      .set({ notificationsSeenAt: now })
      .where(eq(buyers.id, buyerId));
  }

  /**
   * "Obriši sve": SOFT delete — the rows leave the inbox, but the ledger keeps
   * them for the at-most-once dedup (the unique index is not deletedAt-aware
   * on purpose: a cleared notification must never be resent).
   */
  async clearAll(buyerId: string, now: Date = new Date()): Promise<void> {
    await this.db
      .update(pushEvents)
      .set({ deletedAt: now })
      .where(
        and(eq(pushEvents.buyerId, buyerId), isNull(pushEvents.deletedAt)),
      );
    // Cleared implies seen — the bell must not stay lit over hidden rows.
    await this.markSeen(buyerId, now);
  }
}
