import { expect, test } from '@playwright/test';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { auditEvents, billingItems, buyers, disputes, reservations, strikes } from '@so/db/schema';
import {
  belgradeDate,
  buyerLogin,
  buyerOpenDispute,
  db,
  loginAsAdmin,
  loginAsWorker,
  resetDb,
  seedAdmin,
  seedNoShow,
  seedOffer,
  seedRegister,
  seedReservation,
} from './helpers';

/**
 * S7a + S8: the BUYER-CREATED dispute end to end (presign → receipt
 * upload → open → admin decision) and the two-strikes auto-ban (O5). The buyer
 * side runs through the real API on :3100, the venue side through the real UI,
 * the admin side through the real desk app; consequences are asserted straight
 * in the database.
 *
 * The admin area is a desk app (248px sidebar at lg+), so the file uses a
 * 1280px viewport; S8's venue leg opens its own 360px context (one-handed).
 */

test.use({ viewport: { width: 1280, height: 800 } });

test.beforeEach(async () => {
  await resetDb();
});

test('S7a_buyer_opens_dispute: the buyer attaches a receipt through the API, the admin rules for the buyer — the correction is booked, the strike is removed', async ({
  page,
}) => {
  const { venue, buyer } = await seedRegister();
  // Window ended 2h ago; the venue marked "Nije preuzeto" then (inside 24h).
  const offer = await seedOffer(venue.id, -180, -120);
  const { reservation, strike } = await seedNoShow(offer, buyer.id, '7431');
  await seedAdmin();

  // The buyer opens the dispute through the REAL flow: presigned upload of the
  // receipt into (mock) storage, then the open call carrying the key. No swipe
  // (the window is long over), so this lands as an OPEN dispute for the admin.
  const token = await buyerLogin();
  const opened = await buyerOpenDispute(
    token,
    reservation.id,
    'Preuzela sam kesu i platila na kasi, račun je na slici.',
  );
  expect(opened.status).toBe('OPEN');

  // DB: the buyer-created dispute is OPEN and carries the receipt photo key.
  const [seededDispute] = await db
    .select()
    .from(disputes)
    .where(eq(disputes.reservationId, reservation.id));
  expect(seededDispute?.status).toBe('OPEN');
  expect(seededDispute?.receiptPhotoKey).toMatch(new RegExp(`^disputes/${buyer.id}/`));

  await loginAsAdmin(page);

  // Sidebar: Sporovi carries the open-dispute badge (the admin's inbox).
  const disputesLink = page.getByRole('link', { name: /Sporovi/ });
  await expect(disputesLink).toContainText('1');
  await disputesLink.click();

  // Queue → the oldest (only) dispute; the buyer's story is on screen.
  await expect(page.getByRole('heading', { name: 'Sporovi' })).toBeVisible();
  await page.getByRole('link', { name: 'Otvori najstariji spor' }).click();
  await expect(page.getByRole('heading', { name: /Spor/ })).toBeVisible();
  await expect(
    page.getByText('Preuzela sam kesu i platila na kasi', { exact: false }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'U korist kupca', exact: true }).click();
  await expect(page.getByText('Odluka u korist kupca?')).toBeVisible();
  await page.getByRole('button', { name: 'Potvrdi odluku', exact: true }).click();
  await expect(page.getByText('Rešen u korist kupca')).toBeVisible();

  // DB: dispute RESOLVED_BUYER, reservation COLLECTED.
  const [d] = await db.select().from(disputes).where(eq(disputes.id, opened.id));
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

  // DB: the no-show strike is soft-deleted (deletedAt set), never hard-DELETEd.
  const [s] = await db.select().from(strikes).where(eq(strikes.id, strike.id));
  expect(s).toBeDefined();
  expect(s?.deletedAt).not.toBeNull();
});

test('S8_two_strikes_ban: a second strike via „Nije preuzeto" automatically pauses the buyer — the admin sees them as paused', async ({
  page,
  browser,
  baseURL,
}) => {
  const { venue, buyer } = await seedRegister();
  await seedAdmin();

  // Strike #1: a no-show from YESTERDAY, planted directly (already history).
  const yesterdayOffer = await seedOffer(venue.id, -26 * 60, -25 * 60, {
    date: belgradeDate(-1),
  });
  await seedNoShow(yesterdayOffer, buyer.id, '5120', { noShowMarkedMsAgo: 25 * 3600_000 });

  // Strike #2 lands through the REAL venue UI — the crossing event that bans.
  const todayOffer = await seedOffer(venue.id, -90, -5); // grace: end + 60min
  await seedReservation(todayOffer, buyer.id, '3345');

  const venueContext = await browser.newContext({
    viewport: { width: 360, height: 740 },
    baseURL,
  });
  const venuePage = await venueContext.newPage();
  await loginAsWorker(venuePage);
  const row = venuePage.getByRole('listitem').filter({ hasText: '3345' });
  await row.getByRole('button', { name: 'Nije preuzeto' }).click();
  await expect(row.getByText('Nije preuzeto')).toBeVisible();
  await venueContext.close();

  // DB: two live strikes on the buyer.
  const liveStrikes = await db
    .select()
    .from(strikes)
    .where(and(eq(strikes.buyerId, buyer.id), isNull(strikes.deletedAt)));
  expect(liveStrikes).toHaveLength(2);

  // DB: the threshold strike banned the buyer — status BANNED + ~30d expiry.
  const [b] = await db.select().from(buyers).where(eq(buyers.id, buyer.id));
  expect(b?.status).toBe('BANNED');
  expect(b?.banExpiresAt).not.toBeNull();
  expect(b?.banExpiresAt?.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);

  // DB: the SYSTEM audit trail — BUYER_AUTO_BAN with no human actor.
  const bans = await db
    .select()
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.action, 'BUYER_AUTO_BAN'),
        eq(auditEvents.targetId, buyer.id),
        gt(auditEvents.createdAt, new Date(Date.now() - 60_000)),
      ),
    );
  expect(bans).toHaveLength(1);
  expect(bans[0]?.actorUserId).toBeNull();

  // Admin „Kupci": the buyer's row carries the „Pauziran" status pill.
  await loginAsAdmin(page);
  await page.getByRole('link', { name: 'Kupci' }).click();
  const buyerRow = page.getByRole('row').filter({ hasText: 'Kupac Testni' });
  await expect(buyerRow.getByText('Pauziran', { exact: true })).toBeVisible();
});
