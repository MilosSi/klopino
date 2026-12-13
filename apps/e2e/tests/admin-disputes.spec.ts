import { expect, test } from '@playwright/test';
import { and, eq, isNull } from 'drizzle-orm';
import { billingItems, disputes, reservations, strikes } from '@so/db/schema';
import {
  db,
  loginAsAdmin,
  resetDb,
  seedAdmin,
  seedNoShowDispute,
  seedOffer,
  seedRegister,
} from './helpers';

/**
 * S7b/S7c through the REAL admin screens : a dispute filed by
 * the buyer is resolved from the Sporovi desk, and the billing + strike
 * consequences are verified straight in the database. The buyer side (the
 * NO_SHOW reservation, the strike, the OPEN dispute) is planted directly —
 * exactly what the mobile report flow leaves behind — the admin side runs
 * through the real UI.
 *
 * The admin area is a desk app (248px sidebar at lg+), so this spec overrides
 * the register's one-handed 360px viewport.
 */

test.use({ viewport: { width: 1280, height: 800 } });

test.beforeEach(async () => {
  await resetDb();
});

/** Seed one OPEN dispute world and drive the admin to its detail screen. */
async function openDisputeDetail(page: import('@playwright/test').Page) {
  const { venue, buyer } = await seedRegister();
  // Window ended 2h ago; no-show marked at window end, dispute opened 1h ago.
  const offer = await seedOffer(venue.id, -180, -120);
  const seeded = await seedNoShowDispute(
    offer,
    buyer.id,
    '7431',
    'Preuzela sam kesu i platila na kasi, račun imam kod sebe.',
  );
  await seedAdmin();

  await loginAsAdmin(page);

  // Sidebar: Sporovi carries the open-dispute badge (the admin's inbox).
  const disputesLink = page.getByRole('link', { name: /Sporovi/ });
  await expect(disputesLink).toContainText('1');
  await disputesLink.click();

  // Queue: one open dispute; the CTA jumps to the oldest one.
  await expect(page.getByRole('heading', { name: 'Sporovi' })).toBeVisible();
  await page.getByRole('link', { name: 'Otvori najstariji spor' }).click();

  // Detail: reservation context + the buyer's story are on screen.
  await expect(page.getByRole('heading', { name: /Spor/ })).toBeVisible();
  await expect(
    page.getByText('Preuzela sam kesu i platila na kasi', { exact: false }),
  ).toBeVisible();

  return seeded;
}

test('S7b_dispute_resolved_for_buyer: the admin rules „U korist kupca" — the bag becomes collected, the fee is booked, the strike is removed', async ({
  page,
}) => {
  const { reservation, strike, dispute } = await openDisputeDetail(page);

  await page.getByRole('button', { name: 'U korist kupca', exact: true }).click();
  await expect(page.getByText('Odluka u korist kupca?')).toBeVisible();
  await page.getByRole('button', { name: 'Potvrdi odluku', exact: true }).click();

  // The decision panel flips to the read-only resolution card.
  await expect(page.getByText('Rešen u korist kupca')).toBeVisible();
  await expect(page.getByText('skinut', { exact: true })).toBeVisible();

  // DB: dispute RESOLVED_BUYER, reservation COLLECTED.
  const [d] = await db.select().from(disputes).where(eq(disputes.id, dispute.id));
  expect(d?.status).toBe('RESOLVED_BUYER');
  const [r] = await db.select().from(reservations).where(eq(reservations.id, reservation.id));
  expect(r?.status).toBe('COLLECTED');

  // DB: exactly one corrective billing fact — the chain-default 80 RSD bag fee.
  const corrections = await db
    .select()
    .from(billingItems)
    .where(
      and(
        eq(billingItems.reservationId, reservation.id),
        eq(billingItems.type, 'DISPUTE_CORRECTION'),
        isNull(billingItems.deletedAt),
      ),
    );
  expect(corrections).toHaveLength(1);
  expect(corrections[0]?.amount).toBe(80);
  expect(corrections[0]?.period).toMatch(/^\d{4}-\d{2}$/);

  // DB: the strike is soft-deleted (deletedAt set), never hard-DELETEd.
  const [s] = await db.select().from(strikes).where(eq(strikes.id, strike.id));
  expect(s).toBeDefined();
  expect(s?.deletedAt).not.toBeNull();
});

test('S7c_dispute_resolved_for_venue: the admin rules „U korist lokala" — the no-show stays, the strike stays, no correction', async ({
  page,
}) => {
  const { reservation, strike, dispute } = await openDisputeDetail(page);

  await page.getByRole('button', { name: 'U korist lokala', exact: true }).click();
  await expect(page.getByText('Odluka u korist lokala?')).toBeVisible();
  await page.getByRole('button', { name: 'Potvrdi odluku', exact: true }).click();

  // Read-only card: venue-favour banner, the strike stays with the buyer.
  await expect(page.getByText('Rešen u korist lokala')).toBeVisible();
  await expect(page.getByText('ostaje', { exact: true })).toBeVisible();

  // DB: dispute RESOLVED_VENUE, reservation stays NO_SHOW.
  const [d] = await db.select().from(disputes).where(eq(disputes.id, dispute.id));
  expect(d?.status).toBe('RESOLVED_VENUE');
  const [r] = await db.select().from(reservations).where(eq(reservations.id, reservation.id));
  expect(r?.status).toBe('NO_SHOW');

  // DB: the strike row is still live (the buyer keeps exactly one).
  const [s] = await db.select().from(strikes).where(eq(strikes.id, strike.id));
  expect(s?.deletedAt).toBeNull();

  // DB: NO corrective billing fact of any kind for this reservation.
  const corrections = await db
    .select()
    .from(billingItems)
    .where(eq(billingItems.reservationId, reservation.id));
  expect(corrections).toHaveLength(0);
});
