# 0005 — Notifications are sent after commit, at most once, without an outbox

Status: accepted.

## Context

Many state changes notify a buyer: a venue cancelled, a no-show was recorded, a dispute was
decided, a priority token was used. The push sender delivers the push and records it in a ledger
that also serves as the buyer's in-app inbox. Sending from inside the
transaction can tell a buyer about something that then rolls back.

## Decision

Work that must only happen after a successful commit is queued on the transaction scope
(`AfterCommit` in `apps/api/src/db/transaction.ts`) and run after `COMMIT`. If the transaction
rolls back, the queue is dropped. The push sender never throws into the business flow; failures
are logged.

## Consequences

- A buyer is never told about a change that did not happen.
- Delivery is at most once. If the process dies between the commit and the send, that
  notification is lost. The state itself is correct and visible in the app; only the push is
  missing.
- A transactional outbox (a table of pending messages plus a worker) would give at-least-once
  delivery. It was not built because a lost push is an inconvenience here, not a correctness
  problem, and the project avoids extra moving parts until they are needed.
