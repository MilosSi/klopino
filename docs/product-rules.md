# Product rules

Klopino is a marketplace for surplus food in Serbia. Venues (bakeries, pastry shops, restaurants,
markets) sell "surprise bags" of food that would otherwise be thrown away, at a fraction of the
retail value, shortly before closing. Buyers reserve a bag in the mobile app and pay for it at the
venue when they pick it up. The platform earns a fee per collected bag plus a monthly fee per
active venue, billed to the venue's chain once a month.

This document is the product specification the code implements. Decision IDs (`O1`–`O15`) and
scenario IDs (`S1`–`S9`) are referenced from code comments and test names. Where a number is
configurable, the default is given and the place it lives is linked.

## Decisions

| ID | Rule | Why |
|---|---|---|
| O1 | **Payment happens at pickup, not in the app.** | The venue issues a normal fiscal receipt like for any sale, so the platform never handles buyer money, refunds or pre-payment receipts. |
| O2 | **The platform's fee is billed monthly to the chain.** One invoice per chain per month, generated from the platform's own record of collected bags. | Collection is confirmed in the system (code or swipe), so the invoice is derived from data both sides can see. |
| O3 | **Per-bag fee, priced per chain.** Either a fixed amount per bag (default 80 RSD) or a percentage of the bag price (in basis points, rounded to whole RSD). | Predictable for venues. Prices live in the database (`chain_pricing`), effective from a billing period, so a change needs no release. |
| O4 | **Monthly base fee per active venue**, priced per chain, with an optional trial during which the venue pays nothing. | A flat monthly amount is simpler to explain than a yearly membership; the trial removes the entry barrier. |
| O5 | **Reservation with a deadline, confirmation by code, ban after two strikes.** | Controls no-show risk without taking payment up front. |
| O6 | Launch concentrated in a few neighbourhoods. | A marketplace with too few venues per area is empty for buyers. (Go-to-market rule; no code.) |
| O7 | In-app payment is a later version. | Out of scope for this codebase. |
| O8 | **An unconfirmed reservation counts as sold. Silence means billing.** A venue that does not want to be billed must actively mark a no-show within 60 minutes after the pickup window ends. | The main fraud risk is a venue that skips confirmation to avoid the fee, not the buyer. An active false no-show leaves a statistical trace; silence does not. |
| O9 | **Two independent confirmations of pickup.** A bag is collected if the venue enters or scans the buyer's code, *or* the buyer swipes "picked up" in the app (time and GPS recorded). Either one is enough. | A swipe at the venue during the window is strong evidence for the buyer in a dispute. |
| O10 | **Dispute evidence is a photo of the fiscal receipt**, verified through the QR code printed on Serbian fiscal receipts (time, tax ID, amount). A photo of the bag is optional. | Payment at pickup means the buyer always has a receipt. The bag is rung up as a fixed article name (`fiscalArticleName`) so it can be recognised. |
| O11 | **At most 2 bags per buyer per venue per day.** A reservation stops counting when the buyer cancels it on time or the venue cancels it; a late cancel keeps counting. | One buyer (or a reseller) cannot take a venue's whole offer, and a buyer is not penalised for a cancellation that was not their fault. |
| O12 | **A bag costs at most half of the retail value of its contents.** Bag prices must fall inside a platform range per bag category (`STANDARD`, `PREMIUM`, `GURMAN`). | A promise venues can keep at local price points. The ranges are data (`bag_category_limits`), changeable without a release. |
| O13 | **Priority reservation token.** A buyer whose reservation the venue cancels late, or who wins a dispute, gets a one-time token. They point it at a venue; when that venue next publishes, pending tokens are served first (first come, first served) before followers are notified. Valid 30 days; respects O11 and bans; survives a sold-out publish. | Turns the worst moment into loyalty without involving money (O1). |
| O14 | **Ratings: 1–5 stars, only for collected reservations**, given from the history within 48 hours, one per reservation. A rating counts only while its reservation is collected (a later no-show removes it; a won dispute restores it). The average is public from 20 valid ratings. | Ratings follow the reservation's current status, so they cannot be gamed by a later status change and are never deleted. |
| O15 | **"Reliable venue" badge** for venues with at least 50 collected bags and a reservation-cancel rate under 2% over a rolling 90 days. No public cancel percentage. | A public cancel rate is harsh at small volumes; a badge rewards without punishing new venues. An internal reliability score stays admin-only. |

Thresholds for O13–O15 are constants in `packages/domain/src/priority-token.ts` and
`packages/domain/src/rating.ts`.

## Reservation lifecycle

A buyer reserves a bag and receives a 4-digit pickup code (also shown as a QR code). The venue
publishes each day's offer with a **pickup window** set in local time (Europe/Belgrade), for
example 19:30–20:30. All deadlines derive from that window and are computed in UTC:

| Deadline | Value | Example (window 19:30–20:30) |
|---|---|---|
| Free cancellation until | window start − 2 h | 17:30 |
| Buyer swipe accepted from | window start − 15 min | 19:15 |
| Venue may confirm, mark no-show or cancel until | window end + 60 min | 21:30 |
| Unconfirmed reservations auto-close (O8) at | window end + 60 min | 21:30 |
| Buyer may dispute a no-show until | no-show marked + 24 h | next day |

A bag can be reserved until the pickup window ends. The functions are in
`packages/domain/src/reservation/deadlines.ts`; the tests include a daylight-saving transition and
the exact-cutoff boundary.

### Scenarios

| ID | Scenario | Flow | Outcome |
|---|---|---|---|
| S1 | Venue confirms the code | The buyer shows the code; the worker scans or types it; the buyer pays at the till. | Collected; fee billed. |
| S2 | Buyer swipes | The worker hands over the bag without scanning; the buyer swipes "picked up" (time + GPS). | Collected; fee billed. |
| S3 | Nobody confirms | No scan, no swipe, no no-show mark by window end + 60 min. | Auto-closed as collected; fee billed (O8). |
| S4 | Buyer does not come | The worker marks "not collected" before the deadline. | No-show: no fee; the buyer gets a strike and a notification asking whether it is correct. |
| S5 | Cancel on time | The buyer cancels before window start − 2 h. | Bag returns to the offer; no strike; no fee. |
| S6 | Late cancel | The buyer cancels after the cutoff. | Bag returns to the offer; the buyer gets a strike; no fee. |
| S7 | Dispute of a false no-show | See below. | — |
| S8 | Buyer cannot pay at the till | The worker keeps the bag and marks "not collected" (the S4 path). | No-show: strike, no fee; the bag goes back on offer while the window is open. |
| S9 | Buyer's phone is dead | The worker finds today's reservation by the last digits of the buyer's phone number and confirms. | Collected; fee billed. |

A venue may also **close the day** with reservations waiting. Those reservations are cancelled by
the venue: the buyer is notified, gets no strike, and the venue is not billed. A late venue
cancellation earns the buyer a priority token (O13). Frequent venue cancellations count against
the venue's internal reliability score.

### S7 — dispute flow

1. The buyer taps "This is wrong, I picked it up" within 24 hours of the no-show.
2. **Automatic check.** If the buyer disputes while the pickup window is still open and the phone
   reports a location within 150 m of the venue, the dispute resolves for the buyer immediately
   (S7a): the reservation becomes collected, the fee is billed as a correction, the strike is
   removed, and the venue is flagged. The time is the server's; the location comes from the
   buyer's phone and is trusted as sent, so a buyer who fakes it can win this check. This is a
   known limitation: each such win costs the venue one bag fee and adds a flag to the venue, so a
   pattern is visible to admins.
3. Otherwise the buyer submits a photo of the fiscal receipt (required) and of the bag (optional).
4. An admin verifies the receipt against the venue. A match resolves for the buyer (S7b, same
   effects as step 2). No receipt or no match keeps the no-show and the strike (S7c).
5. Two proven false no-shows are grounds for terminating the venue's contract; the admin views
   surface the count against that threshold.

An admin can later reverse a decision in either direction. Reversals never edit history: each
one appends compensating billing rows and events.

Note the two windows: a swipe *collects* a bag from window start − 15 min to window end + 60 min,
but only a location sent *inside* the window auto-resolves a dispute.

### Strikes and bans

- Strikes come from a no-show (S4, and S8, which takes the same path) and a late cancel (S6).
  Losing a dispute (S7c) keeps the no-show strike; winning one removes it.
- A strike expires after 90 days.
- Two active strikes ban the buyer for 30 days; the ban lifts automatically.
- An admin can also ban a buyer, with or without an end date; banning releases the buyer's open
  reservations back to the offer.

Constants: `packages/domain/src/reservation/strikes.ts`.

## Who uses what

- **Buyers** use the mobile app (`apps/mobile`): browse nearby offers by distance, reserve,
  cancel, swipe at pickup, dispute, rate, follow venues, use priority tokens. Sign-up is email +
  password with mandatory email verification before reserving; the phone number is collected for
  S9 lookup and is not verified.
- **Venue staff and owners** use the venue panel (`apps/web`, `/venue`): today's reservations and
  code confirmation, daily offer adjustments, offer templates that publish automatically,
  locations, staff accounts, monthly statements and invoices, and performance across a chain.
- **Platform admins** use the admin panel (`apps/web`, `/admin`): chains and venues, disputes,
  buyers, invoices, platform staff.

The UI ships in Serbian (default), English and Russian.
