import { Injectable } from '@nestjs/common';
import { type DbExecutor } from '@so/db/client';
import { auditEvents } from '@so/db/schema';
import { type AuditAction } from '@so/domain';

export interface AuditEntry {
  readonly actorUserId: string;
  readonly action: AuditAction;
  readonly targetType: string;
  readonly targetId: string;
  readonly payload?: (typeof auditEvents.$inferInsert)['payload'];
}

@Injectable()
export class AuditService {
  /** Append one audit row inside the caller's transaction. */
  async record(tx: DbExecutor, entry: AuditEntry): Promise<void> {
    await tx.insert(auditEvents).values({
      actorUserId: entry.actorUserId,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      payload: entry.payload ?? null,
    });
  }
}
