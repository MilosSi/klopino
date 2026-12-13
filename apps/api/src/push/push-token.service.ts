import { Inject, Injectable } from '@nestjs/common';
import type { PushTokenRegisterRequest } from '@so/contracts';
import { pushTokens } from '@so/db/schema';
import { and, eq, isNull } from 'drizzle-orm';
import { DB_CLIENT, type DbClient } from '../db/db.module';

@Injectable()
export class PushTokenService {
  constructor(@Inject(DB_CLIENT) private readonly db: DbClient) {}

  /**
   * Register the device token for THIS buyer. A device has one owner at a time:
   * any live row holding the same token (this buyer re-registering, or the
   * previous account on a shared device) is soft-deleted first — the partial
   * unique index backs this up at the DB level.
   */
  async register(
    buyerId: string,
    dto: PushTokenRegisterRequest,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(pushTokens)
        .set({ deletedAt: new Date() })
        .where(
          and(eq(pushTokens.token, dto.token), isNull(pushTokens.deletedAt)),
        );
      await tx.insert(pushTokens).values({
        buyerId,
        token: dto.token,
        platform: dto.platform,
        locale: dto.locale,
      });
    });
  }

  /**
   * Unregister (toggle-off / logout). Scoped to the caller's OWN rows — naming
   * someone else's token is a silent no-op, never a probe.
   */
  async unregister(buyerId: string, token: string): Promise<void> {
    await this.db
      .update(pushTokens)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(pushTokens.buyerId, buyerId),
          eq(pushTokens.token, token),
          isNull(pushTokens.deletedAt),
        ),
      );
  }
}
