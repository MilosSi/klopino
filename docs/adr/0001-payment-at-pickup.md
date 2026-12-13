# 0001 — Buyers pay at the venue; the platform bills venues monthly

Status: accepted (product decisions O1, O2, O8 in [product-rules.md](../product-rules.md)).

## Context

Taking payment in the app would make the platform part of every sale: card processing fees,
refunds, and Serbian fiscal rules for pre-paid goods. Venues already have a till and issue a
fiscal receipt for every sale.

## Decision

The buyer reserves in the app and pays at the venue. The platform's revenue is a fee per
collected bag plus a monthly fee per active venue, invoiced to the venue's chain once a month.

Because nothing is paid up front, the system has to know reliably which bags were collected:

- pickup is confirmed by the venue (code or phone lookup) or by the buyer (swipe with time and
  location);
- an unconfirmed reservation is treated as sold when its deadline passes (O8), so a venue cannot
  avoid the fee by not confirming;
- a venue that disputes a sale has to mark a no-show actively and in time, and the buyer can
  contest it with the fiscal receipt.

## Consequences

- Billing is derived data. Every fee is a `billing_items` row created by a reservation outcome
  or by the monthly job; invoices are sums of those rows and must reproduce exactly before they
  are issued (`apps/api/src/billing/`).
- No-shows cost the venue a prepared bag and nothing more, so strikes and bans (O5) are the only
  buyer-side deterrent.
- Disputes need evidence the platform does not own (the receipt), which brings in photo uploads,
  admin review and a correction path in billing.
