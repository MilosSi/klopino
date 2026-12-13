import { expect, test } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { reservations } from '@so/db/schema';
import { db, loginAsWorker, resetDb, seedOffer, seedRegister, seedReservation } from './helpers';

/**
 * The scenario matrix for the venue panel: a worker runs
 * the day ONE-HANDED at 360px against REAL services. Test names carry the
 * spec ids — a failure maps straight to the product scenario.
 */

test.beforeEach(async () => {
  await resetDb();
});

test('S1_reserve_then_confirm_code: the buyer reserves, the worker types 4 digits and confirms pickup', async ({
  page,
}) => {
  const { venue, buyer } = await seedRegister();
  const offer = await seedOffer(venue.id, -30, +30); // window OPEN
  await seedReservation(offer, buyer.id, '4217');

  await loginAsWorker(page);

  // The worker lands on Danas: today's offer + the waiting reservation.
  await expect(page.getByText('4217').first()).toBeVisible();

  // Type the buyer's code on the register keypad.
  for (const digit of ['4', '2', '1', '7']) {
    await page.getByRole('button', { name: digit, exact: true }).click();
  }
  await expect(page.getByText('Rezervacija 4217')).toBeVisible();
  await page.getByTestId('pickup-confirm').click();

  await expect(page.getByText('Kesa je preuzeta.')).toBeVisible();
  // The list row flipped to a collected pill — nothing left to confirm.
  await expect(page.getByText('Preuzeto', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preuzeto', exact: true })).toHaveCount(0);
});

test('day_screen_fits_a_phone: the day screen has no horizontal scrolling at 360px', async ({
  page,
}) => {
  const { venue, buyer } = await seedRegister();
  const offer = await seedOffer(venue.id, -30, +30);
  await seedReservation(offer, buyer.id, '4217');

  await loginAsWorker(page);
  await expect(page.getByText('4217').first()).toBeVisible();

  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
});

test('S4_no_show: the window has ended, the worker sees the deadline countdown and marks „Nije preuzeto"', async ({
  page,
}) => {
  const { venue, buyer } = await seedRegister();
  // Window ended 5 minutes ago → GRACE: no-show deadline = end + 60 min.
  const offer = await seedOffer(venue.id, -90, -5);
  await seedReservation(offer, buyer.id, '3345');

  await loginAsWorker(page);

  // The deadline countdown is visible on the waiting row (S4's whole point).
  const row = page.getByRole('listitem').filter({ hasText: '3345' });
  await expect(row.getByText(/Preuzimanje moguće do .*još/)).toBeVisible();

  await row.getByRole('button', { name: 'Nije preuzeto' }).click();

  // The action pair is gone; the status pill says what happened.
  await expect(page.getByRole('button', { name: 'Nije preuzeto' })).toHaveCount(0);
  await expect(row.getByText('Nije preuzeto')).toBeVisible();
});

test('S9_buyer_without_code: the worker finds the reservation by the last phone digits and confirms', async ({
  page,
}) => {
  const { venue, buyer } = await seedRegister(); // buyer phone …7654321
  const offer = await seedOffer(venue.id, -30, +30);
  await seedReservation(offer, buyer.id, '8824');

  await loginAsWorker(page);

  await page.getByRole('button', { name: 'Telefon' }).click();
  await page.getByLabel('Broj telefona kupca').fill('4321');
  await page.getByRole('button', { name: 'Pronađi' }).click();

  // The lookup surfaces the reservation by phone suffix — confirm THAT match,
  // not the list row (both actions read „Preuzeto").
  await expect(page.getByText('8824').first()).toBeVisible();
  await page.getByTestId('phone-confirm').click();

  await expect(page.getByText('Kesa je preuzeta.')).toBeVisible();
  // S9's core: the pickup is recorded as a PHONE lookup, not a code entry.
  const [row] = await db.select().from(reservations).where(eq(reservations.code, '8824'));
  expect(row?.status).toBe('COLLECTED');
  expect(row?.collectedVia).toBe('PHONE_LOOKUP');
});
