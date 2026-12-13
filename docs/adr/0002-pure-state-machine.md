# 0002 — Reservation status changes only through a pure state machine

Status: accepted.

## Context

A reservation's status drives money (fees), sanctions (strikes, bans) and inventory. It changes
from several places: buyer actions, venue actions, admin decisions and a scheduled job. Events
arrive twice (double taps, retries, job reruns) and concurrently (a venue confirms while the
auto-close job runs).

## Decision

`transition(state, event, ctx)` in `packages/domain/src/reservation/transition.ts` is the only
function that decides the next status. It is pure: it receives the current state and the time,
and returns the new status plus a list of effects (bill a fee, issue a strike, restore a bag,
notify the buyer). It has no database access and no framework imports.

The API applies a result in one transaction (`apps/api/src/reservation/reservation.service.ts`):
lock the row `FOR UPDATE`, write the status, append a `reservation_events` row, apply the
effects. An event that was already applied comes back with `replay: true`, and the caller then
writes nothing.

## Consequences

- Every rule can be unit-tested without a database: deadlines at the exact cutoff, a DST date,
  re-delivery, every invalid transition. The domain package enforces a coverage threshold.
- Adding an event or a status is a compile error until every `switch` handles it
  (`assertNever`).
- Effects are data, so the same list drives the API, the tests and the audit log.
- The cost is a translation layer (`apply-effects.ts`) between effects and SQL, and the
  discipline that production code never writes `status` anywhere else. Tests do seed rows in
  arbitrary states directly.
