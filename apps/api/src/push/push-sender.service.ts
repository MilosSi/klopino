import { Inject, Injectable } from '@nestjs/common';
import { PUSH_LOCALES, type PushKind, type PushLocale } from '@so/contracts';
import { pushEvents, pushTokens, venueFollows } from '@so/db/schema';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { composePush } from './push-copy';
import {
  PUSH_PROVIDER,
  type PushMessage,
  type PushProvider,
} from './push.types';
import { safeError } from '../infra/safe-error';

const BELGRADE = 'Europe/Belgrade';

/** Belgrade wall-clock "HH:mm" for notification copy (display, not comparison). */
export function belgradeTime(at: Date): string {
  return new Intl.DateTimeFormat('sr-Latn-RS', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: BELGRADE,
  }).format(at);
}

function asLocale(value: string): PushLocale {
  return (PUSH_LOCALES as readonly string[]).includes(value)
    ? (value as PushLocale)
    : 'sr';
}

export type SendOutcome = 'sent' | 'duplicate' | 'no_tokens';

@Injectable()
export class PushSenderService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    @Inject(PUSH_PROVIDER) private readonly provider: PushProvider,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PushSenderService.name);
  }

  /**
   * Send `kind` about `subjectId` to one buyer — AT MOST ONCE, ever: the
   * (kind, subject, buyer) ledger row is claimed first (insert-first, same
   * pattern as the state machine), so cron re-runs and double deliveries are
   * no-ops. Composes per-device locale; reaps tokens Expo reports dead.
   * Never throws — a push failure must not sink the business flow around it.
   */
  async notifyBuyer(
    buyerId: string,
    kind: PushKind,
    subjectId: string,
    params: Record<string, string>,
  ): Promise<SendOutcome> {
    try {
      const tokens = await this.db
        .select({ token: pushTokens.token, locale: pushTokens.locale })
        .from(pushTokens)
        .where(
          and(eq(pushTokens.buyerId, buyerId), isNull(pushTokens.deletedAt)),
        )
        .orderBy(desc(pushTokens.createdAt));

      // The ledger row doubles as the in-app INBOX row — store the copy as
      // composed for the newest device's locale ('sr' with no device: the
      // inbox still records what happened even when no push can be delivered).
      const inboxCopy = composePush(
        kind,
        asLocale(tokens[0]?.locale ?? 'sr'),
        params,
      );
      const claimed = await this.db
        .insert(pushEvents)
        .values({
          kind,
          subjectId,
          buyerId,
          title: inboxCopy.title,
          body: inboxCopy.body,
        })
        .onConflictDoNothing()
        .returning({ id: pushEvents.id });
      if (claimed.length === 0) return 'duplicate';
      if (tokens.length === 0) return 'no_tokens';

      const messages: PushMessage[] = tokens.map((row) => ({
        to: row.token,
        ...composePush(kind, asLocale(row.locale), params),
        data: { kind, subjectId },
      }));
      const tickets = await this.provider.send(messages);

      const gone = tickets
        .filter((ticket) => ticket.deviceGone)
        .map((ticket) => ticket.to);
      if (gone.length > 0) {
        await this.db
          .update(pushTokens)
          .set({ deletedAt: new Date() })
          .where(
            and(inArray(pushTokens.token, gone), isNull(pushTokens.deletedAt)),
          );
      }
      this.logger.info(
        {
          kind,
          subjectId,
          devices: messages.length,
          failed: tickets.filter((ticket) => !ticket.ok).length,
          reaped: gone.length,
        },
        'push sent',
      );
      return 'sent';
    } catch (error) {
      this.logger.error(
        { kind, subjectId, error: safeError(error) },
        'push send failed — business flow unaffected',
      );
      return 'no_tokens';
    }
  }

  /**
   * Favorites fan-out: tell every follower of a venue that its offers just
   * went live — called ONCE per venue publish, with the CHEAPEST of the
   * inserted offers (the copy advertises the entry price; „od X"
   * phrasing is a copy concern). Per-follower ledger rows (keyed by that
   * offer id) keep this idempotent across publish paths.
   */
  async notifyFollowersOfPublish(
    venue: { id: string; name: string },
    offer: {
      id: string;
      price: number;
      windowStartUtc: Date;
      windowEndUtc: Date;
    },
  ): Promise<void> {
    try {
      const followers = await this.db
        .select({ buyerId: venueFollows.buyerId })
        .from(venueFollows)
        .where(
          and(
            eq(venueFollows.venueId, venue.id),
            isNull(venueFollows.deletedAt),
          ),
        );
      let sent = 0;
      for (const follower of followers) {
        const outcome = await this.notifyBuyer(
          follower.buyerId,
          'OFFER_PUBLISHED',
          offer.id,
          {
            venue: venue.name,
            price: String(offer.price),
            window: `${belgradeTime(offer.windowStartUtc)}–${belgradeTime(offer.windowEndUtc)}`,
          },
        );
        if (outcome === 'sent') sent += 1;
      }
      this.logger.info(
        {
          venueId: venue.id,
          offerId: offer.id,
          followers: followers.length,
          sent,
        },
        'publish fan-out finished',
      );
    } catch (error) {
      this.logger.error(
        { venueId: venue.id, offerId: offer.id, error: safeError(error) },
        'publish fan-out failed — publishing unaffected',
      );
    }
  }
}
