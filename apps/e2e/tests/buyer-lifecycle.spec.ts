import { expect, test } from '@playwright/test';
import { and, eq, isNull } from 'drizzle-orm';
import { billingItems, dailyOffers, reservations, strikes } from '@so/db/schema';
import {
  buyerCancel,
  buyerLogin,
  buyerReserve,
  db,
  loginAsWorker,
  resetDb,
  seedOffer,
  seedRegister,
} from './helpers';

/**
 * The buyer lifecycle against REAL services: the buyer side runs
 * through the actual API on :3100 (bearer auth — the buyer app is native),
 * the venue side through the real UI at 360px. Billing and strike consequences
 * are verified straight in the database — the spine of S2/S3/S5/S6.
 */

test.beforeEach(async () => {
  await resetDb();
});

test('S2_S3_reserve_to_billing: the buyer reserves through the API, the worker sees the cash-desk row and confirms the code — the fee is booked', async ({
  page,
}) => {
  const { venue } = await seedRegister();
  const offer = await seedOffer(venue.id, -30, +30); // window OPEN
  const token = await buyerLogin();
  const { id, code } = await buyerReserve(token, offer.id);

  await loginAsWorker(page);

  // The waiting row carries the buyer's name AND the kasa line:
  // WHICH bag to hand over and what to ring up.
  const row = page.getByRole('listitem').filter({ hasText: code });
  await expect(row.getByText('Kupac Testni')).toBeVisible();
  await expect(row.getByText('Standard kesa · 400 RSD')).toBeVisible();

  // Type the code on the register keypad and confirm the match.
  for (const digit of code.split('')) {
    await page.getByRole('button', { name: digit, exact: true }).click();
  }
  await expect(page.getByText(`Rezervacija ${code}`)).toBeVisible();
  await page.getByTestId('pickup-confirm').click();

  await expect(page.getByText('Kesa je preuzeta.')).toBeVisible();
  // The list row flipped to a collected pill — nothing left to confirm.
  await expect(page.getByText('Preuzeto', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preuzeto', exact: true })).toHaveCount(0);

  // DB: reservation COLLECTED; exactly ONE bag fee, the chain-default 80 RSD.
  const [r] = await db.select().from(reservations).where(eq(reservations.id, id));
  expect(r?.status).toBe('COLLECTED');
  const fees = await db
    .select()
    .from(billingItems)
    .where(
      and(
        eq(billingItems.reservationId, id),
        eq(billingItems.type, 'BAG_FEE'),
        isNull(billingItems.deletedAt),
      ),
    );
  expect(fees).toHaveLength(1);
  expect(fees[0]?.amount).toBe(80);
  expect(fees[0]?.period).toMatch(/^\d{4}-\d{2}$/);
});

test('S5_cancel_on_time: cancelling before the cutoff (start − 2h) — no strike, the bag returns to the offer', async ({
  page,
}) => {
  const { venue, buyer } = await seedRegister();
  // Window starts in +150 min → cancel cutoff is +30 min from now: still on time.
  const offer = await seedOffer(venue.id, 150, 210);
  const token = await buyerLogin();
  const { id } = await buyerReserve(token, offer.id);

  // The reserve really took a bag (2 seeded → 1) — so "restored" below is honest.
  const [afterReserve] = await db.select().from(dailyOffers).where(eq(dailyOffers.id, offer.id));
  expect(afterReserve?.bagCountRemaining).toBe(1);

  await buyerCancel(token, id);

  // DB: CANCELLED_ON_TIME, zero strikes, inventory restored, nothing billed.
  const [r] = await db.select().from(reservations).where(eq(reservations.id, id));
  expect(r?.status).toBe('CANCELLED_ON_TIME');
  const buyerStrikes = await db
    .select()
    .from(strikes)
    .where(and(eq(strikes.buyerId, buyer.id), isNull(strikes.deletedAt)));
  expect(buyerStrikes).toHaveLength(0);
  const [restored] = await db.select().from(dailyOffers).where(eq(dailyOffers.id, offer.id));
  expect(restored?.bagCountRemaining).toBe(2);
  const billed = await db.select().from(billingItems).where(eq(billingItems.reservationId, id));
  expect(billed).toHaveLength(0);

  // Venue UI: the hero shows the freed count again; the row wears the on-time pill.
  await loginAsWorker(page);
  const remainingLine = page.locator('p').filter({ hasText: 'preostalo za preuzimanje' });
  await expect(remainingLine.getByText('2', { exact: true })).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: 'Kupac Testni' });
  await expect(row.getByText('Otkazano na vreme')).toBeVisible();
});

test('S6_cancel_late: cancelling after the cutoff — CANCELLED_LATE, one LATE_CANCEL strike, the bag is still returned', async ({
  page,
}) => {
  const { venue, buyer } = await seedRegister();
  // Window starts in +90 min → the −2h cutoff passed 30 min ago: late cancel.
  const offer = await seedOffer(venue.id, 90, 150);
  const token = await buyerLogin();
  const { id } = await buyerReserve(token, offer.id);

  await buyerCancel(token, id);

  // DB: CANCELLED_LATE + exactly one LATE_CANCEL strike; the bag still returns
  // to the offer (someone else can grab it), and nothing is billed.
  const [r] = await db.select().from(reservations).where(eq(reservations.id, id));
  expect(r?.status).toBe('CANCELLED_LATE');
  const buyerStrikes = await db
    .select()
    .from(strikes)
    .where(and(eq(strikes.buyerId, buyer.id), isNull(strikes.deletedAt)));
  expect(buyerStrikes).toHaveLength(1);
  expect(buyerStrikes[0]?.reason).toBe('LATE_CANCEL');
  const [restored] = await db.select().from(dailyOffers).where(eq(dailyOffers.id, offer.id));
  expect(restored?.bagCountRemaining).toBe(2);
  const billed = await db.select().from(billingItems).where(eq(billingItems.reservationId, id));
  expect(billed).toHaveLength(0);

  // Venue UI: the row wears the distinct late-cancel pill.
  await loginAsWorker(page);
  const row = page.getByRole('listitem').filter({ hasText: 'Kupac Testni' });
  await expect(row.getByText('Otkazano kasno')).toBeVisible();
});
