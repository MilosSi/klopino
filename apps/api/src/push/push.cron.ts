import { Inject, Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  buyers,
  dailyOffers,
  ratings,
  reservations,
  strikes,
  venues,
} from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { RATING_WINDOW_HOURS } from '@so/domain';
import { and, desc, eq, gt, isNotNull, isNull, lt } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { CronHeartbeatService } from '../infra/cron-heartbeat.service';
import { belgradeTime, PushSenderService } from './push-sender.service';

/** Reminder fires inside the last N minutes of the pickup window. */
const REMINDER_WINDOW_MS = 30 * 60 * 1000;

/** The rating nudge waits this long after the window — time to open the bag at home. */
const RATE_NUDGE_DELAY_MS = 2 * 60 * 60 * 1000;

@Injectable()
export class PushCron {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly sender: PushSenderService,
    private readonly heartbeat: CronHeartbeatService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PushCron.name);
  }

  /**
   * WINDOW_REMINDER sweep: every RESERVED reservation whose window ends within
   * 30 minutes gets its one reminder (the CODE travels in the message). The
   * sender's ledger makes re-runs no-ops, so the sweep is idempotent.
   */
  @Cron(CronExpression.EVERY_5_MINUTES, { name: 'push-window-reminder' })
  async windowReminderSweep(now: Date = new Date()): Promise<{ sent: number }> {
    const result = await this.heartbeat.run('push-window-reminder', () =>
      this.sweepWindowReminders(now),
    );
    return result ?? { sent: 0 };
  }

  private async sweepWindowReminders(now: Date): Promise<{ sent: number }> {
    const due = await this.db
      .select({
        reservationId: reservations.id,
        buyerId: reservations.buyerId,
        code: reservations.code,
        windowEndUtc: dailyOffers.windowEndUtc,
        venueName: venues.name,
      })
      .from(reservations)
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .where(
        and(
          eq(reservations.status, 'RESERVED'),
          gt(dailyOffers.windowEndUtc, now),
          lt(
            dailyOffers.windowEndUtc,
            new Date(now.getTime() + REMINDER_WINDOW_MS),
          ),
        ),
      );
    this.logger.info({ due: due.length }, 'window-reminder sweep started');

    let sent = 0;
    for (const row of due) {
      const minutes = Math.max(
        1,
        Math.ceil((row.windowEndUtc.getTime() - now.getTime()) / 60_000),
      );
      const outcome = await this.sender.notifyBuyer(
        row.buyerId,
        'WINDOW_REMINDER',
        row.reservationId,
        {
          minutes: String(minutes),
          venue: row.venueName,
          until: belgradeTime(row.windowEndUtc),
          code: row.code,
        },
      );
      if (outcome === 'sent') sent += 1;
    }
    this.logger.info({ sent }, 'window-reminder sweep finished');
    return { sent };
  }

  /**
   * RATE_REMINDER sweep (O14): a CONFIRMED collection gets one "kakva je bila
   * kesa?" nudge ~2h after its window, while the 48h rating window is still
   * open and no rating exists yet. Ledger dedup makes re-runs no-ops.
   */
  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'push-rate-reminder' })
  async rateReminderSweep(now: Date = new Date()): Promise<{ sent: number }> {
    const result = await this.heartbeat.run('push-rate-reminder', () =>
      this.sweepRateReminders(now),
    );
    return result ?? { sent: 0 };
  }

  private async sweepRateReminders(now: Date): Promise<{ sent: number }> {
    const due = await this.db
      .select({
        reservationId: reservations.id,
        buyerId: reservations.buyerId,
        venueName: venues.name,
      })
      .from(reservations)
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .leftJoin(
        ratings,
        and(eq(ratings.reservationId, reservations.id), notDeleted(ratings)),
      )
      .where(
        and(
          eq(reservations.status, 'COLLECTED'),
          notDeleted(reservations),
          // Nudge zone: window over for 2h+, rating window (48h) still open.
          lt(
            dailyOffers.windowEndUtc,
            new Date(now.getTime() - RATE_NUDGE_DELAY_MS),
          ),
          gt(
            dailyOffers.windowEndUtc,
            new Date(now.getTime() - RATING_WINDOW_HOURS * 3600_000),
          ),
          isNull(ratings.id),
        ),
      );
    let sent = 0;
    for (const row of due) {
      const outcome = await this.sender.notifyBuyer(
        row.buyerId,
        'RATE_REMINDER',
        row.reservationId,
        { venue: row.venueName },
      );
      if (outcome === 'sent') sent += 1;
    }
    this.logger.info({ due: due.length, sent }, 'rate-reminder sweep finished');
    return { sent };
  }

  /**
   * BAN_LIFTED sweep: a buyer whose temporary ban just expired gets the
   * "welcome back" once per ban — the ledger subject is the newest strike of
   * that ban, so a later, separate ban notifies again.
   */
  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'push-ban-lifted' })
  async banLiftedSweep(now: Date = new Date()): Promise<{ sent: number }> {
    const result = await this.heartbeat.run('push-ban-lifted', () =>
      this.sweepBanLifted(now),
    );
    return result ?? { sent: 0 };
  }

  private async sweepBanLifted(now: Date): Promise<{ sent: number }> {
    const expired = await this.db
      .select({ buyerId: buyers.id })
      .from(buyers)
      .where(
        and(
          eq(buyers.status, 'BANNED'),
          isNotNull(buyers.banExpiresAt),
          lt(buyers.banExpiresAt, now),
        ),
      );
    let sent = 0;
    for (const row of expired) {
      const [latestStrike] = await this.db
        .select({ id: strikes.id })
        .from(strikes)
        .where(eq(strikes.buyerId, row.buyerId))
        .orderBy(desc(strikes.at))
        .limit(1);
      if (!latestStrike) continue;
      const outcome = await this.sender.notifyBuyer(
        row.buyerId,
        'BAN_LIFTED',
        latestStrike.id,
        {},
      );
      if (outcome === 'sent') sent += 1;
    }
    this.logger.info(
      { expired: expired.length, sent },
      'ban-lifted sweep finished',
    );
    return { sent };
  }
}
