import { Inject, Injectable } from '@nestjs/common';
import type { MeResponse } from '@so/contracts';
import { buyers, strikes } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { BAN_THRESHOLD } from '@so/domain';
import { and, eq, sql } from 'drizzle-orm';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { AuthError } from '../auth/errors';
import { activeStrikesWhere } from '../common/active-strikes';

@Injectable()
export class MeService {
  constructor(@Inject(DB_CLIENT) private readonly db: DbClient) {}

  async get(buyerId: string): Promise<MeResponse> {
    const [buyer] = await this.db
      .select({
        id: buyers.id,
        name: buyers.name,
        email: buyers.email,
        phone: buyers.phone,
        status: buyers.status,
        banExpiresAt: buyers.banExpiresAt,
        savedMealsCount: buyers.savedMealsCount,
        emailVerifiedAt: buyers.emailVerifiedAt,
      })
      .from(buyers)
      .where(and(eq(buyers.id, buyerId), notDeleted(buyers)));
    if (!buyer) throw new AuthError('UNAUTHENTICATED');
    const [counted] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(strikes)
      .where(and(eq(strikes.buyerId, buyerId), activeStrikesWhere(new Date())));
    const { emailVerifiedAt, ...rest } = buyer;
    return {
      ...rest,
      emailVerified: emailVerifiedAt !== null,
      activeStrikeCount: counted?.count ?? 0,
      strikeLimit: BAN_THRESHOLD,
    };
  }
}
