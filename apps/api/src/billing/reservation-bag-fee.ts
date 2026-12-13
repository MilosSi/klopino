import { type DbExecutor } from '@so/db/client';
import { bagFeeAmount, billingPeriodOf, type FeeModel } from '@so/domain';
import { resolveChainPricing } from './chain-pricing';

export interface ReservationBagFeeInput {
  readonly chainId: string;
  /** The instant the item books (server `now`) — keys the pricing period. */
  readonly now: Date;
  /** `daily_offers.price` — the snapshot basis for a PERCENT model. */
  readonly price: number;
}

/**
 * The per-bag fee that applies to ONE reservation: `bagFeeAmount(
 * pricing, price)` with the chain's effective-dated pricing for
 * billingPeriodOf(now) — FIXED amount or PERCENT of the offer's snapshot
 * price. `now` keys the period because that is the period the item
 * lands on (corrections book into the month of resolution), so an invoice
 * never carries another month's fee.
 *
 * Single read path for both the collection effect (BILL_BAG_FEE) and the
 * dispute preview + correction (BILL_DISPUTE_CORRECTION), so „preview ==
 * booking" holds by construction. There is deliberately NO lookup of an
 * already-booked item: a disputed reservation is a NO_SHOW and never booked a
 * BAG_FEE, and the one-fee-per-reservation partial unique index is the
 * backstop against double booking.
 */
export interface ReservationBagFee {
  readonly amount: number;
  /** The model the amount came from — for the billing log line only. */
  readonly feeModel: FeeModel;
}

export async function reservationBagFee(
  db: DbExecutor,
  input: ReservationBagFeeInput,
): Promise<ReservationBagFee> {
  const pricing = await resolveChainPricing(
    db,
    input.chainId,
    billingPeriodOf(input.now),
  );
  return {
    amount: bagFeeAmount(pricing, input.price),
    feeModel: pricing.feeModel,
  };
}
