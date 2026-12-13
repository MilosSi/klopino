import { expect, test, type Locator, type Page } from '@playwright/test';
import { and, eq, isNull } from 'drizzle-orm';
import { billingItems, dailyOffers, reservations } from '@so/db/schema';
import {
  buyerLogin,
  buyerReserve,
  db,
  loginAsWorker,
  resetDb,
  seedOffer,
  seedRegister,
} from './helpers';

/**
 * Multi-category day: one venue sells TWO categories at once.
 * The day view renders ONE hero per category, each with ITS OWN
 * counts; closing one category never touches the other; the kasa
 * confirm panel names WHICH bag to hand over. Buyer side through the real
 * API on :3100, venue side through the real UI at 360px, money in the DB.
 */

test.beforeEach(async () => {
  await resetDb();
});

/** The category's own hero card, scoped via the category chip text. */
function heroFor(page: Page, chipText: string): Locator {
  return page.locator('.zc-hero').filter({ hasText: chipText });
}

/** The innermost div holding the exact tile label is the stat tile itself. */
function statTile(hero: Locator, label: string): Locator {
  return hero
    .locator('div')
    .filter({ has: hero.page().getByText(label, { exact: true }) })
    .last();
}

test('multi_category_day: two heroes with their own numbers, closing one category leaves the other untouched, the cash desk names the bag', async ({
  page,
}) => {
  const { venue } = await seedRegister();
  const standard = await seedOffer(venue.id, -30, +30, {
    category: 'STANDARD',
    price: 400,
    bagCountTotal: 3,
    bagCountRemaining: 3,
  });
  const gurman = await seedOffer(venue.id, -30, +30, {
    category: 'GURMAN',
    price: 800,
    bagCountTotal: 1,
    bagCountRemaining: 1,
  });
  const token = await buyerLogin();
  const { id: reservationId, code } = await buyerReserve(token, gurman.id);

  await loginAsWorker(page);

  // TWO heroes, one per category, each with ITS OWN numbers.
  await expect(page.locator('.zc-hero')).toHaveCount(2);
  const standardHero = heroFor(page, 'Standard kesa');
  const gurmanHero = heroFor(page, 'Gurman kesa');

  // STANDARD: untouched 3 of 3, nobody waiting.
  await expect(standardHero.getByText('od 3 objavljenih')).toBeVisible();
  const standardRemaining = standardHero
    .locator('p')
    .filter({ hasText: 'preostalo za preuzimanje' });
  await expect(standardRemaining.getByText('3', { exact: true })).toBeVisible();
  await expect(statTile(standardHero, 'čeka')).toHaveText(/^0\s*čeka$/);

  // GURMAN: the reserve really took the only bag — 0 of 1 left, 1 waiting.
  await expect(gurmanHero.getByText('od 1 objavljenih')).toBeVisible();
  const gurmanRemaining = gurmanHero.locator('p').filter({ hasText: 'preostalo za preuzimanje' });
  await expect(gurmanRemaining.getByText('0', { exact: true })).toBeVisible();
  await expect(statTile(gurmanHero, 'čeka')).toHaveText(/^1\s*čeka$/);

  // Close STANDARD — „danas ništa" for that line. Zero reservations on it,
  // so the confirm is a plain second tap (the cancel-reason dialog only
  // exists on the waiting > 0 branch).
  await standardHero.getByRole('button', { name: 'Zatvori danas' }).click();
  await standardHero.getByRole('button', { name: 'Potvrdi zatvaranje' }).click();

  // STANDARD hero flips to the CLOSED state: the republish stepper replaces
  // the close control…
  await expect(standardHero.getByRole('button', { name: 'Objavi 1' })).toBeVisible();
  await expect(standardHero.getByRole('button', { name: 'Zatvori danas' })).toHaveCount(0);
  await expect(standardHero.getByText('od 0 objavljenih')).toBeVisible();
  // …while the GURMAN hero is untouched: still live, counts intact.
  await expect(gurmanHero.getByRole('button', { name: 'Zatvori danas' })).toBeVisible();
  await expect(gurmanHero.getByText('od 1 objavljenih')).toBeVisible();
  await expect(statTile(gurmanHero, 'čeka')).toHaveText(/^1\s*čeka$/);

  // Kasa: keypad the GURMAN code — the confirm panel names WHICH bag to hand
  // over (em dash identity line) BEFORE the worker confirms anything.
  for (const digit of code.split('')) {
    await page.getByRole('button', { name: digit, exact: true }).click();
  }
  await expect(page.getByText(`Rezervacija ${code}`)).toBeVisible();
  await expect(page.getByText('Gurman kesa — 800 RSD')).toBeVisible();
  await page.getByTestId('pickup-confirm').click();
  await expect(page.getByText('Kesa je preuzeta.')).toBeVisible();

  // DB: the GURMAN reservation is COLLECTED with exactly ONE bag fee (80).
  const [collected] = await db
    .select()
    .from(reservations)
    .where(eq(reservations.id, reservationId));
  expect(collected?.status).toBe('COLLECTED');
  const fees = await db
    .select()
    .from(billingItems)
    .where(
      and(
        eq(billingItems.reservationId, reservationId),
        eq(billingItems.type, 'BAG_FEE'),
        isNull(billingItems.deletedAt),
      ),
    );
  expect(fees).toHaveLength(1);
  expect(fees[0]?.amount).toBe(80);

  // STANDARD closed to 0/0 and never took a reservation…
  const [closedStandard] = await db
    .select()
    .from(dailyOffers)
    .where(eq(dailyOffers.id, standard.id));
  expect(closedStandard?.status).toBe('CLOSED');
  expect(closedStandard?.bagCountTotal).toBe(0);
  expect(closedStandard?.bagCountRemaining).toBe(0);
  const standardReservations = await db
    .select()
    .from(reservations)
    .where(eq(reservations.dailyOfferId, standard.id));
  expect(standardReservations).toHaveLength(0);

  // …and the close never touched the GURMAN line: still PUBLISHED, total 1,
  // remaining 0 (the reserve decremented it — not the close).
  const [liveGurman] = await db.select().from(dailyOffers).where(eq(dailyOffers.id, gurman.id));
  expect(liveGurman?.status).toBe('PUBLISHED');
  expect(liveGurman?.bagCountTotal).toBe(1);
  expect(liveGurman?.bagCountRemaining).toBe(0);
});
