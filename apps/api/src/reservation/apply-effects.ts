import { type DbExecutor } from '@so/db/client';
import { restoreBag } from '@so/db/inventory';
import {
  auditEvents,
  billingItems,
  buyers,
  priorityTokens,
  reservations,
  strikes,
  venues,
} from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  assertNever,
  banExpiresAt,
  billingPeriodOf,
  type BillingItemType,
  type Effect,
  type FeeModel,
  inTrial,
  isBuyerBanned,
  reachesBanThreshold,
  strikeExpiresAt,
} from '@so/domain';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import { type PinoLogger } from 'nestjs-pino';
import { activeStrikesWhere } from '../common/active-strikes';

export interface EffectContext {
  readonly reservationId: string;
  readonly venueId: string;
  readonly buyerId: string;
  readonly dailyOfferId: string;
  /**
   * The per-bag fee for this reservation, computed ONCE in
   * load-state (model-aware: FIXED amount or PERCENT of the offer snapshot
   * price) and locked on the item. This layer never knows the fee model.
   */
  readonly bagFee: number;
  /** The model `bagFee` came from + the offer snapshot price — billing log context. */
  readonly feeModel: FeeModel;
  readonly price: number;
  /** The venue's trial end (null = no trial) — silences fee inserts. */
  readonly trialEndsAt: Date | null;
  /**
   * The instant the bag "happened": the offer's windowStartUtc. Fee effects
   * check the trial against THIS, never against `now` (see BILL_* below).
   */
  readonly bagAt: Date;
  readonly now: Date;
  /** The owning service's pino logger — every billing item creation is logged. */
  readonly logger: PinoLogger;
}

/**
 * CLAUDE.md: every billing item creation is logged (reservationId, type,
 * period, amount, fee model, price — no PII). The audit-grade record is the
 * billing_items row itself; this is the operator's trace.
 */
function logBillingItem(
  ctx: EffectContext,
  type: BillingItemType,
  amount: number,
  period: string,
): void {
  ctx.logger.info(
    {
      action: 'BILLING_ITEM_CREATE',
      reservationId: ctx.reservationId,
      venueId: ctx.venueId,
      type,
      period,
      amount,
      feeModel: ctx.feeModel,
      price: ctx.price,
    },
    'billing item created',
  );
}

/**
 * Apply the side effects a `transition()` requested. Runs inside the caller's
 * transaction so the status change + effects commit atomically. This is the
 * "imperative shell": the domain decided WHAT, here we DO it.
 */
export async function applyEffects(
  db: DbExecutor,
  ctx: EffectContext,
  effects: readonly Effect[],
): Promise<void> {
  for (const effect of effects) {
    switch (effect.type) {
      case 'RESTORE_INVENTORY':
        await restoreBag(db, ctx.dailyOfferId);
        break;
      case 'SET_COLLECTED_VIA':
        await db
          .update(reservations)
          .set({ collectedVia: effect.via })
          .where(eq(reservations.id, ctx.reservationId));
        break;
      case 'RECORD_SWIPE':
        await db
          .update(reservations)
          .set({
            swipeAt: effect.at,
            swipeLat: effect.lat,
            swipeLng: effect.lng,
          })
          .where(eq(reservations.id, ctx.reservationId));
        break;
      case 'MARK_NO_SHOW_AT':
        await db
          .update(reservations)
          .set({ noShowMarkedAt: effect.at })
          .where(eq(reservations.id, ctx.reservationId));
        break;
      // The trial check for BOTH fee rows is keyed to the BAG day (ctx.bagAt = the offer
      // window start), not to the instant the row is written. The trial covers
      // the bag, not the paperwork: a dispute about a bag exchanged on the
      // last trial day but resolved a week later must stay free, exactly as the
      // honest path (venue confirming pickup that day) would have been. The
      // ReservationEvent log still records the transition; only the money row
      // is skipped. The billing PERIOD stays `now` (corrections book into
      // the month of resolution).
      case 'BILL_BAG_FEE': {
        if (inTrial(ctx.trialEndsAt, ctx.bagAt)) break;
        const period = billingPeriodOf(ctx.now);
        await db.insert(billingItems).values({
          venueId: ctx.venueId,
          reservationId: ctx.reservationId,
          type: 'BAG_FEE',
          amount: ctx.bagFee,
          period,
        });
        logBillingItem(ctx, 'BAG_FEE', ctx.bagFee, period);
        break;
      }
      case 'BILL_DISPUTE_CORRECTION': {
        if (inTrial(ctx.trialEndsAt, ctx.bagAt)) break;
        const period = billingPeriodOf(ctx.now);
        // Buyer won a no-show dispute: reinstate the bag fee as a corrective row
        // (audit-distinct from normal sales). Same fee, never overwrites the
        // no-show history. The partial unique index keeps reruns from doubling it.
        await db.insert(billingItems).values({
          venueId: ctx.venueId,
          reservationId: ctx.reservationId,
          type: 'DISPUTE_CORRECTION',
          amount: ctx.bagFee,
          period,
        });
        logBillingItem(ctx, 'DISPUTE_CORRECTION', ctx.bagFee, period);
        break;
      }
      case 'INCREMENT_COLLECTED_BAGS':
        await db
          .update(venues)
          .set({ collectedBagsTotal: sql`${venues.collectedBagsTotal} + 1` })
          .where(eq(venues.id, ctx.venueId));
        break;
      case 'ISSUE_STRIKE':
        await db.insert(strikes).values({
          buyerId: ctx.buyerId,
          reservationId: ctx.reservationId,
          reason: effect.reason,
          expiresAt: strikeExpiresAt(ctx.now),
        });
        // O5 auto-ban: the strike that reaches BAN_THRESHOLD bans the buyer
        // for BAN_DURATION_DAYS — same transaction, so strike + ban + audit
        // commit atomically. Skipped when the buyer is already EFFECTIVELY
        // banned (isBuyerBanned — a permanent ban must never be downgraded to
        // a timed one, and a re-delivered event must not re-audit).
        await autoBanAtThreshold(db, ctx);
        break;
      case 'REMOVE_STRIKE':
        // Soft delete — set deletedAt rather than a hard DELETE, so the
        // strike's history survives (active-strike counts filter deletedAt).
        await db
          .update(strikes)
          .set({ deletedAt: ctx.now })
          .where(
            and(
              eq(strikes.reservationId, ctx.reservationId),
              eq(strikes.buyerId, ctx.buyerId),
              notDeleted(strikes),
            ),
          );
        break;
      case 'RESTORE_STRIKE':
        // Inverse of REMOVE_STRIKE (dispute override to the venue): clear the
        // soft delete on this reservation's strike. Restored even if it has
        // meanwhile expired — history correctness; expiry is read-side only.
        await db
          .update(strikes)
          .set({ deletedAt: null })
          .where(
            and(
              eq(strikes.reservationId, ctx.reservationId),
              eq(strikes.buyerId, ctx.buyerId),
            ),
          );
        break;
      case 'BILL_DISPUTE_CORRECTION_REVERSAL': {
        // The override cancels a booked DISPUTE_CORRECTION with a NEW negative
        // row on the CURRENT open period (billing is append-only; issued
        // invoices stay immutable). Outside the one-fee-per-reservation
        // partial unique's type set, so it can coexist with the correction.
        //
        // Existence guard (deliberately TIME-independent, unlike the
        // inTrial fee skips): a reversal only makes sense against a booked
        // correction. If none exists (the win landed during trial, or a
        // historic gap), skipping is the only correct move — "reversing" a
        // fee that was never charged would credit the venue free money.
        const [correction] = await db
          .select({ amount: billingItems.amount })
          .from(billingItems)
          .where(
            and(
              eq(billingItems.reservationId, ctx.reservationId),
              eq(billingItems.type, 'DISPUTE_CORRECTION'),
              notDeleted(billingItems),
            ),
          );
        if (!correction) break;
        const period = billingPeriodOf(ctx.now);
        await db.insert(billingItems).values({
          venueId: ctx.venueId,
          reservationId: ctx.reservationId,
          type: 'DISPUTE_CORRECTION_REVERSAL',
          // Mirror the booked correction's amount (not the CURRENT bagFee):
          // effective-dated pricing may have changed since the correction was
          // booked, and the pair must always net to exactly zero.
          amount: -correction.amount,
          period,
        });
        logBillingItem(
          ctx,
          'DISPUTE_CORRECTION_REVERSAL',
          -correction.amount,
          period,
        );
        break;
      }
      case 'DECREMENT_COLLECTED_BAGS':
        // Inverse of INCREMENT_COLLECTED_BAGS — atomic, floored at 0
        // defensively (the counter is a display stat, never a ledger).
        await db
          .update(venues)
          .set({
            collectedBagsTotal: sql`greatest(${venues.collectedBagsTotal} - 1, 0)`,
          })
          .where(eq(venues.id, ctx.venueId));
        break;
      case 'REVOKE_PRIORITY_TOKEN':
        // The O13 token this dispute win minted is taken back — but ONLY if
        // still unspent. Zero rows affected (spent / absent / already revoked)
        // is success: a consumed token stays consumed, per product decision.
        await db
          .update(priorityTokens)
          .set({ deletedAt: ctx.now })
          .where(
            and(
              eq(priorityTokens.sourceReservationId, ctx.reservationId),
              eq(priorityTokens.source, 'DISPUTE_WON'),
              isNull(priorityTokens.consumedReservationId),
              notDeleted(priorityTokens),
            ),
          );
        break;
      case 'PUSH_NO_SHOW_QUESTION':
      case 'PUSH_VENUE_CANCELLED':
      case 'RED_FLAG_VENUE':
        // Notification / anti-fraud signalling — out of scope here (handled by
        // the notifications layer and admin). No DB state to write yet.
        break;
      case 'SET_CANCELLATION_REASON':
        await db
          .update(reservations)
          .set({
            cancellationReason: effect.reason,
            cancellationNote: effect.note,
          })
          .where(eq(reservations.id, ctx.reservationId));
        break;
      default:
        return assertNever(effect);
    }
  }
}

/**
 * O5: count the buyer's active strikes after an ISSUE_STRIKE; at the
 * threshold, ban (status BANNED + 30d expiry via the domain fns) and append a
 * SYSTEM audit row (actorUserId null — no admin drove this). The domain owns
 * the rule (reachesBanThreshold / banExpiresAt / isBuyerBanned); this is the
 * imperative shell.
 */
async function autoBanAtThreshold(
  db: DbExecutor,
  ctx: EffectContext,
): Promise<void> {
  // Serialize per buyer: two strikes landing concurrently (different venues,
  // MVCC snapshots) would each count only their own strike, both stay below
  // the threshold and the ban is missed — or both cross it and double-audit.
  // The xact advisory lock (same pattern as create.ts) makes the second tx
  // wait for the first commit, so its count sees every prior strike. It
  // auto-releases on commit/rollback and blocks only this buyer's key.
  await db.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`autoban:${ctx.buyerId}`}))`,
  );
  const [counted] = await db
    .select({ value: count() })
    .from(strikes)
    .where(and(eq(strikes.buyerId, ctx.buyerId), activeStrikesWhere(ctx.now)));
  const strikeCount = counted?.value ?? 0;
  if (!reachesBanThreshold(strikeCount)) return;

  const [buyer] = await db
    .select({ status: buyers.status, banExpiresAt: buyers.banExpiresAt })
    .from(buyers)
    .where(and(eq(buyers.id, ctx.buyerId), notDeleted(buyers)));
  if (!buyer || isBuyerBanned(buyer, ctx.now)) return;

  // DECISION (O5): an auto-ban deliberately does NOT cancel the buyer's
  // existing RESERVED reservations — they were made in good standing and may
  // still be collected — and sends no mail; only NEW reservations are blocked.

  const expiresAt = banExpiresAt(ctx.now);
  await db
    .update(buyers)
    .set({ status: 'BANNED', banExpiresAt: expiresAt })
    .where(eq(buyers.id, ctx.buyerId));
  await db.insert(auditEvents).values({
    actorUserId: null,
    action: 'BUYER_AUTO_BAN',
    targetType: 'buyer',
    targetId: ctx.buyerId,
    payload: { strikeCount, banExpiresAt: expiresAt.toISOString() },
  });
}
