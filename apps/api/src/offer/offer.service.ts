import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  DailyOfferAdjustRequest,
  DailyOfferPublishRequest,
} from '@so/contracts';
import { type DbClient } from '@so/db/client';
import { notDeleted } from '@so/db/soft-delete';
import {
  chains,
  dailyOffers,
  offerTemplateLines,
  offerTemplates,
  reservations,
  venues,
} from '@so/db/schema';
import {
  adHocPublishable,
  adjustOffer,
  adjustTotalAllowed,
  autoPublishes,
  BAG_CATEGORIES,
  belgradeDateISO,
  plannedDailyOffers,
  publishHourReached,
  resolveEffectiveTemplate,
  resolveTrialEnd,
  type TemplateLine,
  templatePublishesOn,
  type TrialStartMode,
  venuePublishes,
  venueServes,
} from '@so/domain';
import { and, asc, count, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { PriorityConsumeService } from './priority-consume.service';
import { DB_CLIENT } from '../db/db.module';
import { inTransaction } from '../db/transaction';
import { PushSenderService } from '../push/push-sender.service';
import { ReservationService } from '../reservation/reservation.service';
import { accessibleVenueIds } from '../staff/access';
import { VenueLifecycleError } from '../venue/venue-lifecycle.errors';
import { OfferPublishError } from './offer-publish.errors';

type DailyOfferRow = typeof dailyOffers.$inferSelect;
type TemplateRow = typeof offerTemplates.$inferSelect;

/** Ladder rank for a stable category order (STANDARD → PREMIUM → GURMAN). */
function ladderRank(category: TemplateLine['category']): number {
  return BAG_CATEGORIES.indexOf(category);
}

@Injectable()
export class OfferService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly reservationService: ReservationService,
    private readonly pushSender: PushSenderService,
    private readonly priorityConsume: PriorityConsumeService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(OfferService.name);
  }

  /**
   * The template lines of every given template in ONE query, grouped and
   * sorted by the category ladder. Lines are the shape of "what the venue
   * sells" — one (category, price, count) per line.
   */
  private async loadLinesByTemplate(
    templateIds: string[],
  ): Promise<Map<string, TemplateLine[]>> {
    const linesByTemplate = new Map<string, TemplateLine[]>();
    if (templateIds.length === 0) return linesByTemplate;
    const rows = await this.db
      .select({
        templateId: offerTemplateLines.templateId,
        category: offerTemplateLines.category,
        bagCount: offerTemplateLines.bagCount,
        price: offerTemplateLines.price,
      })
      .from(offerTemplateLines)
      .where(
        and(
          notDeleted(offerTemplateLines),
          inArray(offerTemplateLines.templateId, templateIds),
        ),
      );
    for (const { templateId, ...line } of rows) {
      const group = linesByTemplate.get(templateId);
      if (group) group.push(line);
      else linesByTemplate.set(templateId, [line]);
    }
    for (const group of linesByTemplate.values()) {
      group.sort((a, b) => ladderRank(a.category) - ladderRank(b.category));
    }
    return linesByTemplate;
  }

  /**
   * The venue's day as a BUYER sees it, cheapest first: PUBLISHED, not
   * deleted, bags left. A publish can be partial — one category can join a
   * day that already sells others — so the offer that fronts the day is the
   * cheapest of the WHOLE day, never merely of the batch just inserted.
   * `null` when nothing is buyable any more.
   */
  private async cheapestLiveOffer(
    venueId: string,
    dateISO: string,
  ): Promise<{
    id: string;
    price: number;
    windowStartUtc: Date;
    windowEndUtc: Date;
  } | null> {
    const [offer] = await this.db
      .select({
        id: dailyOffers.id,
        price: dailyOffers.price,
        windowStartUtc: dailyOffers.windowStartUtc,
        windowEndUtc: dailyOffers.windowEndUtc,
      })
      .from(dailyOffers)
      .where(
        and(
          eq(dailyOffers.venueId, venueId),
          eq(dailyOffers.date, dateISO),
          eq(dailyOffers.status, 'PUBLISHED'),
          gt(dailyOffers.bagCountRemaining, 0),
          notDeleted(dailyOffers),
        ),
      )
      // Ladder-independent: price decides, the id only breaks ties.
      .orderBy(asc(dailyOffers.price), asc(dailyOffers.id))
      .limit(1);
    return offer ?? null;
  }

  /**
   * Everything that follows a publish inserting rows for (venue, date), in the
   * order the product demands: armed O13 tokens reserve FIRST (FIFO, against
   * the cheapest LIVE bag — a token must never take a pricier bag without the
   * buyer's consent), then followers hear ONE push carrying that entry price.
   * `dayWasOpen` = the venue already had an offer for this date BEFORE the
   * insert: a later split publish adds bags to an open day, and must not
   * re-notify. Nothing buyable left → neither happens.
   */
  private async announcePublish(
    venue: { id: string; name: string },
    dateISO: string,
    dayWasOpen: boolean,
  ): Promise<void> {
    const front = await this.cheapestLiveOffer(venue.id, dateISO);
    if (!front) return;
    await this.priorityConsume.consumeForPublish(venue.id, front.id);
    if (!dayWasOpen) {
      await this.pushSender.notifyFollowersOfPublish(venue, front);
    }
  }

  /**
   * FIRST_PUBLISH trial trigger — fires at most once per venue, ONLY when
   * the chain's mode says so and the trigger never fired before. Defensive
   * set-if-null on BOTH trialStartedAt AND trialEndsAt:
   * a row that already carries a trialEndsAt has had its trial decided —
   * admin-set (VENUE_TRIAL_ADJUST), legacy (pre-marker backfill), or directly
   * seeded — even if trialStartedAt is somehow missing on it; the marker
   * alone is only trusted to cover the "no trial" case (trialEndsAt NULL +
   * trialStartedAt set). Requiring both null means a legacy/seeded row is
   * NEVER overwritten here, only a genuinely untouched venue. End =
   * resolveTrialEnd(config, now): the chain's negotiated fixed date while
   * future, else now + trialDays, else null (no trial at all — billed from
   * day one).
   */
  private async startTrialOnFirstPublish(
    venueId: string,
    chain: {
      trialDays: number;
      trialStartMode: TrialStartMode;
      trialUntil: Date | null;
    },
    now: Date,
  ): Promise<void> {
    if (chain.trialStartMode !== 'FIRST_PUBLISH') return;
    await this.db
      .update(venues)
      .set({ trialStartedAt: now, trialEndsAt: resolveTrialEnd(chain, now) })
      .where(
        and(
          eq(venues.id, venueId),
          isNull(venues.trialStartedAt),
          isNull(venues.trialEndsAt),
        ),
      );
  }

  /**
   * Instantiate the day's offers per venue from its EFFECTIVE template:
   * the chain default unless the venue overrides it — ONE daily_offers row PER
   * template line. Idempotent: the partial unique
   * `(venue_id, date, category)` index + `onConflictDoNothing` means a rerun
   * (or a double-fired cron) inserts nothing new. A chain default is shared by
   * many venues, so the offer's venueId is the venue's, not the template's
   * owner.
   *
   * `belgradeHourNow` gates each template on its own `publishTimeLocal` (the
   * hourly cron's catch-up: a template publishes on the first tick at/after
   * its configured hour). It defaults to 23 — "whole day, every hour already
   * reached" — so manual/backfill callers and any caller written before the
   * publish-hour feature keep publishing everything due that day.
   */
  async publishForDate(
    dateISO: string,
    belgradeHourNow = 23,
  ): Promise<{ created: number }> {
    this.logger.info(
      { date: dateISO, hour: belgradeHourNow },
      'auto-publish started',
    );
    // The REAL wall clock of this run — the trial trigger anchors
    // "trial starts now" to it, never to the (possibly backfilled) dateISO.
    const now = new Date();

    const liveVenues = await this.db
      .select({
        id: venues.id,
        name: venues.name,
        chainId: venues.chainId,
        usesChainDefault: venues.usesChainDefault,
        status: venues.status,
        publishingPaused: venues.publishingPaused,
        deactivated: venues.deactivated,
      })
      .from(venues)
      .where(notDeleted(venues));

    // Venues whose day is ALREADY open (any category published for this date
    // before this run): a publish now only ADDS bags, so their followers must
    // not be notified a second time (split publish).
    const openBefore = new Set(
      (
        await this.db
          .select({ venueId: dailyOffers.venueId })
          .from(dailyOffers)
          .where(and(eq(dailyOffers.date, dateISO), notDeleted(dailyOffers)))
      ).map((row) => row.venueId),
    );

    const liveTemplates = await this.db
      .select()
      .from(offerTemplates)
      .where(and(eq(offerTemplates.active, true), notDeleted(offerTemplates)));
    const chainDefaults = new Map<string, TemplateRow>();
    const venueOverrides = new Map<string, TemplateRow>();
    for (const t of liveTemplates) {
      if (t.chainId !== null) chainDefaults.set(t.chainId, t);
      if (t.venueId !== null) venueOverrides.set(t.venueId, t);
    }
    // All live templates' lines in ONE query — never per venue in the loop.
    const linesByTemplate = await this.loadLinesByTemplate(
      liveTemplates.map((t) => t.id),
    );

    // Trial config for every chain in the loop in ONE query — the
    // FIRST_PUBLISH trigger needs it after each venue's first insert.
    const chainIds = [...new Set(liveVenues.map((venue) => venue.chainId))];
    const trialConfigByChain = new Map(
      chainIds.length === 0
        ? []
        : (
            await this.db
              .select({
                id: chains.id,
                trialDays: chains.trialDays,
                trialStartMode: chains.trialStartMode,
                trialUntil: chains.trialUntil,
              })
              .from(chains)
              .where(inArray(chains.id, chainIds))
          ).map((chain) => [chain.id, chain]),
    );

    let created = 0; // daily_offers ROWS inserted (≥1 per publishing venue)
    let venuesPublished = 0;
    let candidates = 0;
    for (const venue of liveVenues) {
      // Publish-gate: admin lifecycle + the owner switches (pause/deactivation)
      // in one domain rule. ONBOARDING and ACTIVE both publish.
      if (!venuePublishes(venue)) {
        continue;
      }
      const chainDefault = chainDefaults.get(venue.chainId) ?? null;
      const override = venueOverrides.get(venue.id) ?? null;
      // Effective template: a chain with no default and a venue with no override
      // simply has nothing to publish.
      const effective: TemplateRow | null = chainDefault
        ? resolveEffectiveTemplate(
            chainDefault,
            override,
            venue.usesChainDefault,
          )
        : override;
      if (
        !effective ||
        !autoPublishes(effective.publishMode) || // MANUAL templates are skipped by the cron
        !templatePublishesOn(effective.daysOfWeek, dateISO) ||
        !publishHourReached(effective.publishTimeLocal, belgradeHourNow)
      ) {
        continue;
      }
      candidates += 1;
      const lines = linesByTemplate.get(effective.id) ?? [];
      if (lines.length === 0) {
        // A template row cannot be created without lines — a lineless one
        // means the invariant was bypassed (direct DB write): a human must look,
        // so this is `error`. Skip defensively, never synthesize an offer.
        this.logger.error(
          { templateId: effective.id, venueId: venue.id },
          'template has no live lines — skipped',
        );
        continue;
      }
      const planned = plannedDailyOffers(effective, lines, dateISO);
      const inserted = await this.db
        .insert(dailyOffers)
        .values(
          planned.map((offer) => ({
            ...offer,
            venueId: venue.id,
            templateId: effective.id,
          })),
        )
        // The ONLY unique on daily_offers is the partial
        // (venue_id, date, category) index, so the targetless form suffices —
        // no need to spell the partial target (drizzle's targetWhere) out.
        .onConflictDoNothing()
        .returning({ id: dailyOffers.id });
      if (inserted.length > 0) {
        created += inserted.length;
        venuesPublished += 1;
        // A venue's FIRST publish may start its trial clock (billing
        // correctness before notifications). FK integrity guarantees the
        // chain config is in the map.
        const trialConfig = trialConfigByChain.get(venue.chainId);
        if (trialConfig) {
          await this.startTrialOnFirstPublish(venue.id, trialConfig, now);
        }
        // O13 consume + ONE follower push per venue (never one per category
        // row), both fronted by the cheapest LIVE bag of the day. A send
        // failure never blocks the cron.
        await this.announcePublish(
          { id: venue.id, name: venue.name },
          dateISO,
          openBefore.has(venue.id),
        );
      }
    }

    this.logger.info(
      {
        date: dateISO,
        hour: belgradeHourNow,
        candidates,
        venuesPublished,
        created,
      },
      'auto-publish finished',
    );
    return { created };
  }

  /**
   * The venue dashboard's daily-offer read, scoped to the caller's venues:
   * a venue outside the caller's scope yields 404 (existence never leaked).
   * Defaults to today's Belgrade date; at most one row per (venue, date,
   * category).
   */
  async listForVenue(
    venueId: string,
    userId: string,
    date?: string,
    now: Date = new Date(),
  ): Promise<
    Pick<
      DailyOfferRow,
      | 'id'
      | 'venueId'
      | 'category'
      | 'date'
      | 'bagCountTotal'
      | 'bagCountRemaining'
      | 'price'
      | 'windowStartUtc'
      | 'windowEndUtc'
      | 'status'
    >[]
  > {
    const ids = await accessibleVenueIds(this.db, userId);
    if (!ids.includes(venueId)) {
      throw new NotFoundException();
    }
    return this.db
      .select({
        id: dailyOffers.id,
        venueId: dailyOffers.venueId,
        category: dailyOffers.category,
        date: dailyOffers.date,
        bagCountTotal: dailyOffers.bagCountTotal,
        bagCountRemaining: dailyOffers.bagCountRemaining,
        price: dailyOffers.price,
        windowStartUtc: dailyOffers.windowStartUtc,
        windowEndUtc: dailyOffers.windowEndUtc,
        status: dailyOffers.status,
      })
      .from(dailyOffers)
      .where(
        and(
          eq(dailyOffers.venueId, venueId),
          eq(dailyOffers.date, date ?? belgradeDateISO(now)),
        ),
      );
  }

  /**
   * Ad-hoc "objavi danas" (GTM §3.2): publish TODAY's offers from the venue's
   * EFFECTIVE template — ONE offer per template line — deliberately
   * ignoring BOTH the template's daysOfWeek (the whole point is a day the
   * schedule skips) AND its publishTimeLocal (this is an explicit manual
   * override by the venue, not the hourly cron — the publish hour gates
   * catch-up publishing, not a human tapping the button right now). Refused
   * with a stable code when the day's offers are already live, the window has
   * ended, there is no template to publish from, or `counts` names a category
   * the template lacks. Counts default to the template lines' bagCounts;
   * `counts` overrides per category (0 skips the category today).
   */
  async publishTodayForVenue(
    venueId: string,
    userId: string,
    req: DailyOfferPublishRequest,
    now: Date = new Date(),
  ): Promise<DailyOfferRow[]> {
    const ids = await accessibleVenueIds(this.db, userId);
    if (!ids.includes(venueId)) {
      throw new NotFoundException();
    }
    const [venue] = await this.db
      .select({
        name: venues.name,
        chainId: venues.chainId,
        usesChainDefault: venues.usesChainDefault,
        status: venues.status,
        publishingPaused: venues.publishingPaused,
        deactivated: venues.deactivated,
      })
      .from(venues)
      .where(and(eq(venues.id, venueId), notDeleted(venues)));
    if (!venue) {
      throw new NotFoundException();
    }
    // A deactivated (or admin-suspended) venue serves nobody; a paused one
    // gets its own code so the UI can say "skini pauzu pa objavi".
    if (!venueServes(venue)) {
      throw new VenueLifecycleError('VENUE_NOT_SERVING');
    }
    if (venue.publishingPaused) {
      throw new OfferPublishError('VENUE_PAUSED');
    }
    // Trial config of the venue's chain — the FIRST_PUBLISH trigger
    // needs it if this turns out to be the venue's first publish ever.
    const [trialConfig] = await this.db
      .select({
        trialDays: chains.trialDays,
        trialStartMode: chains.trialStartMode,
        trialUntil: chains.trialUntil,
      })
      .from(chains)
      .where(eq(chains.id, venue.chainId));

    const liveTemplates = await this.db
      .select()
      .from(offerTemplates)
      .where(
        and(
          eq(offerTemplates.active, true),
          notDeleted(offerTemplates),
          or(
            eq(offerTemplates.venueId, venueId),
            eq(offerTemplates.chainId, venue.chainId),
          ),
        ),
      );
    const chainDefault = liveTemplates.find((t) => t.chainId !== null) ?? null;
    const override = liveTemplates.find((t) => t.venueId !== null) ?? null;
    const effective: TemplateRow | null = chainDefault
      ? resolveEffectiveTemplate(chainDefault, override, venue.usesChainDefault)
      : override;
    if (!effective) {
      throw new OfferPublishError('NO_TEMPLATE');
    }

    const linesByTemplate = await this.loadLinesByTemplate([effective.id]);
    const lines = linesByTemplate.get(effective.id) ?? [];
    if (lines.length === 0) {
      // A template row cannot be created without lines — a lineless one
      // means the invariant was bypassed (direct DB write): a human must look,
      // so this is `error`. Refuse defensively, never synthesize an offer.
      this.logger.error(
        { templateId: effective.id, venueId },
        'template has no live lines — nothing to publish',
      );
      throw new OfferPublishError('NO_TEMPLATE');
    }
    const planned = plannedDailyOffers(effective, lines, belgradeDateISO(now));
    const head = planned[0];
    if (!head) {
      // Unreachable (lines ≥ 1 just above) — narrowed instead of a non-null
      // assertion.
      throw new OfferPublishError('NO_TEMPLATE');
    }
    // All lines share the template head's window, so one check covers all.
    if (!adHocPublishable(head.windowEndUtc, now)) {
      throw new OfferPublishError('WINDOW_PASSED');
    }

    let toPublish = planned;
    const counts = req.counts;
    if (counts !== undefined) {
      const lineCategories = new Set(lines.map((line) => line.category));
      if (counts.some((count) => !lineCategories.has(count.category))) {
        throw new OfferPublishError('BAG_CATEGORY_NOT_IN_TEMPLATE');
      }
      const countByCategory = new Map(
        counts.map((count) => [count.category, count.bagCountTotal]),
      );
      toPublish = planned
        .map((offer) => {
          const total =
            countByCategory.get(offer.category) ?? offer.bagCountTotal;
          return { ...offer, bagCountTotal: total, bagCountRemaining: total };
        })
        // An explicit 0 means "skip this category today", not a closed offer.
        .filter((offer) => offer.bagCountTotal > 0);
    }

    // Read BEFORE inserting: an open day (any category already published)
    // means this publish only ADDS bags — followers must not hear twice.
    const [openRow] = await this.db
      .select({ id: dailyOffers.id })
      .from(dailyOffers)
      .where(
        and(
          eq(dailyOffers.venueId, venueId),
          eq(dailyOffers.date, head.date),
          notDeleted(dailyOffers),
        ),
      )
      .limit(1);
    const dayWasOpen = openRow !== undefined;

    const inserted =
      toPublish.length > 0
        ? await this.db
            .insert(dailyOffers)
            .values(
              toPublish.map((offer) => ({
                ...offer,
                venueId,
                templateId: effective.id,
              })),
            )
            // Sole unique on daily_offers: the partial (venue, date, category)
            // index — the targetless form suffices (see publishForDate).
            .onConflictDoNothing()
            .returning()
        : [];
    if (inserted.length === 0) {
      // Every category already holds a live offer today. An all-zero `counts`
      // body (which would land here saying the wrong thing) is refused at the
      // contract boundary — `toPublish` is empty only if the schema was
      // bypassed, and "already published" is the safe answer either way.
      throw new OfferPublishError('ALREADY_PUBLISHED');
    }
    this.logger.info(
      {
        venueId,
        date: head.date,
        offers: inserted.length,
        offerIds: inserted.map((offer) => offer.id),
      },
      'ad-hoc offers published',
    );
    // A venue's FIRST publish may start its trial clock. FK integrity
    // guarantees the chain row exists.
    if (trialConfig) {
      await this.startTrialOnFirstPublish(venueId, trialConfig, now);
    }
    // O13 consume against the cheapest LIVE bag of the day + (only when this
    // publish opened the day) the single follower push at that entry price.
    await this.announcePublish(
      { id: venueId, name: venue.name },
      head.date,
      dayWasOpen,
    );
    return inserted;
  }

  /**
   * Venue "danas N / danas ništa" tap, scoped to the caller's venues.
   * With `cancelReservations` (GTM: the venue cancels the day) every still-
   * RESERVED reservation of the offer is driven through the state machine
   * (VENUE_CANCEL — no strike, no billing) in the SAME transaction as the
   * close, so a crash can never close the day but leave buyers waiting.
   */
  async adjustDailyOffer(
    offerId: string,
    userId: string,
    req: DailyOfferAdjustRequest,
    now: Date = new Date(),
  ): Promise<DailyOfferRow> {
    const ids = await accessibleVenueIds(this.db, userId);
    const [current] = ids.length
      ? await this.db
          .select({ id: dailyOffers.id })
          .from(dailyOffers)
          .where(
            and(eq(dailyOffers.id, offerId), inArray(dailyOffers.venueId, ids)),
          )
      : [];
    if (!current) {
      throw new NotFoundException();
    }
    return inTransaction(this.db, async (scope) => {
      const { tx } = scope;
      let cancelled = 0;
      if (req.cancelReservations === true) {
        // Cancel BEFORE zeroing the counts: each VENUE_CANCEL restores its bag
        // (remaining +1 must stay ≤ total), then the close writes 0/0.
        const waiting = await tx
          .select({ id: reservations.id })
          .from(reservations)
          .where(
            and(
              eq(reservations.dailyOfferId, offerId),
              eq(reservations.status, 'RESERVED'),
            ),
          );
        // The contracts refine guarantees cancelReason is present whenever
        // cancelReservations is true, but TS can't see across the Zod
        // boundary — narrow explicitly rather than a non-null assertion.
        if (req.cancelReason === undefined) {
          throw new OfferPublishError('CANCEL_REASON_REQUIRED');
        }
        const cancelReason = req.cancelReason;
        const cancelNote = req.cancelNote;
        for (const r of waiting) {
          await this.reservationService.apply(
            r.id,
            { type: 'VENUE_CANCEL', reason: cancelReason, note: cancelNote },
            now,
            scope,
          );
          cancelled += 1;
        }
      }
      // Committed = bags spoken for today (waiting + collected + auto-closed +
      // no-show; cancellations released theirs), counted from LIVE rows after
      // any cancels — never the counter delta, which a previous close would
      // have zeroed. It is both the adjust floor and what the new remaining
      // subtracts: a collected or auto-closed bag stays consumed forever.
      const [committedRow] = await tx
        .select({ committed: count() })
        .from(reservations)
        .where(
          and(
            eq(reservations.dailyOfferId, offerId),
            inArray(reservations.status, [
              'RESERVED',
              'COLLECTED',
              'AUTO_CLOSED',
              'NO_SHOW',
            ]),
          ),
        );
      const committed = committedRow?.committed ?? 0;
      if (!adjustTotalAllowed(req.bagCountTotal, committed)) {
        throw new OfferPublishError('BELOW_COMMITTED');
      }
      const next = adjustOffer(committed, req.bagCountTotal);
      const [updated] = await tx
        .update(dailyOffers)
        .set({
          bagCountTotal: next.bagCountTotal,
          bagCountRemaining: next.bagCountRemaining,
          status: next.status,
        })
        .where(eq(dailyOffers.id, offerId))
        .returning();
      if (!updated) {
        throw new NotFoundException();
      }
      if (req.cancelReservations === true) {
        this.logger.info(
          { offerId, cancelled },
          'day closed with reservations cancelled',
        );
      }
      return updated;
    });
  }
}
