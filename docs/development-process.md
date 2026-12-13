# Development process: the reservation lifecycle

Klopino was developed as an independent engineering project using an AI-assisted,
specification-driven workflow. Architectural decisions, implementation constraints, testing
requirements and code reviews guided the development process. Selected engineering decisions and
development artifacts are included in the repository.

This page follows one feature, the reservation lifecycle, from the product rules to the verified
behaviour. Dates and quotes come from the project's private commit history and phase records (this
public repository starts from a single snapshot commit). Explanations added while writing this
page are marked *(retrospective)*.

## How work was organised

- **Rules first.** The product rules (now [product-rules.md](product-rules.md)) were written and
  agreed before any code. Where a rule was missing, the work stopped and the question went back to
  the product owner instead of being guessed.
- **A constitution for the code.** [`CLAUDE.md`](../CLAUDE.md) states the non-negotiable
  engineering rules: where status may change, how money and time are stored, how authorization is
  scoped, what must be tested. It is written for both human and AI contributors, and reviews check
  changes against it.
- **Phases with a written plan and a "done when".** Each phase had a record with the scope, the
  design and the checks that must pass before the next phase starts.
- **Test first.** Tests are written and seen failing before the implementation. Scenario tests
  carry the scenario ID (`S1`–`S9`) so a failure points at the rule.
- **Implementation by AI agents within that frame, then review.** Agents implemented planned
  tasks; a separate review pass looked for bugs and rule violations; findings were fixed with new
  tests. Small conventional commits, each leaving the build green.

## 1. Requirements

The lifecycle comes from one product constraint: buyers pay at the venue (O1), so the platform
only earns when a pickup is recorded. Three rules follow, and they shaped everything else:

- **Silence means sold (O8).** If nobody confirms or disputes, the reservation is billed after a
  grace period. The product analysis named the venue, not the buyer, as the likelier cheater: a
  venue that skips confirmation avoids the fee.
- **Two independent confirmations (O9).** The venue's code entry or the buyer's swipe; either is
  enough, and the swipe doubles as evidence.
- **Disputes with external evidence (O10).** The fiscal receipt's QR code, checked against the
  venue.

The nine scenarios S1–S9 were written as a table of flows and outcomes before the design. They
later became the names of the tests.

## 2. Domain rules as a table

The implementation plan turned the scenarios into a transition table: from-status, event, guard,
to-status, side effects. An excerpt of the original phase record for the domain core (June 2026):

> **Goal:** every rule from §1 + §2 as **pure, tested functions** in `@so/domain`. No HTTP, no DB,
> no framework. This is the heart of the system — write tests first (S1–S9 + cross-cutting), watch
> them fail, then implement.
>
> **All events idempotent** — re-delivery (cron rerun, double tap, retry) checks current status
> first; if already in target state, succeed with no side effects (no double-bill).
>
> **Done-when**
> - Full §2 matrix green at the domain level.
> - Mutating any rule constant (e.g. 60min→61min, 2h→3h) breaks a test.
> - No `status` write anywhere outside `transition()`.

The same record split responsibilities explicitly: *"the DB enforces atomicity (sold-out race,
unique code) — the domain models the rules, guards, idempotency, and deadlines."*

## 3. Technical design

- A pure `transition(state, event, ctx)` returning status and effects as data
  ([ADR 0002](adr/0002-pure-state-machine.md)).
- Deadlines in UTC arithmetic only; local pickup windows converted once when an offer is built.
  *(retrospective)* Keeping the conversion out of the deadline code meant the daylight-saving
  risk lived in one function, which has its own DST tests.
- Inventory as a conditional `UPDATE … WHERE remaining > 0`, never read-then-write.
- One transaction per state change, with an append-only event row.

## 4. Implementation, test first

The domain core landed on 2026-06-13 in four commits: deadlines and cancel, then collect, then
no-show and auto-close, then disputes with an exhaustive `assertNever`. Each commit added the
scenario tests first. The phase record notes the tests were *"mutation-verified"*: rule constants
were changed by hand to confirm a test fails.

The reserve flow ([`create.ts`](../apps/api/src/reservation/create.ts)) came in the offer-engine
phase the same day: O11 check, atomic decrement, unique pickup code.

## 5. What review found

A review pass over the first implementation, the same day, produced findings that were each fixed
with a test that failed first. Three of them concern this feature:

- **Concurrent events could double-bill.** The service read the status without a row lock, so two
  overlapping transactions could both see `RESERVED` and both bill. *"Domain idempotency can't
  help once both read the same state."* Fix: `FOR UPDATE` on the reservation row; test: five
  concurrent confirmations on one reservation bill once and none fail.
- **A dispute won by the buyer billed a plain fee.** The correction was indistinguishable from a
  normal sale. Fix: a separate `DISPUTE_CORRECTION` effect, plus a partial unique index allowing at
  most one fee-bearing row per reservation as a database backstop.
- **Collection had no time window.** A swipe could be recorded at any time. The product owner
  decided two separate rules: staff confirmation has no lower bound (staff are present), while a
  buyer swipe counts only from 15 minutes before the window, because a swipe is evidence. Both
  bounds got exact-second tests.

## 6. Requirements that surfaced later

Using the product surfaced gaps the original table did not cover. Each went back through the same
loop: rule → table → test → code.

- **A venue closing a day with reservations waiting** (2026-07-05): a new `VENUE_CANCEL` event,
  buyer at no fault, no billing, allowed only until the auto-close deadline so it cannot be used to
  dodge a fee.
- **Reserving after the window ended** (2026-07-18) was possible and could never be collected. The
  rule `reserveOpen` moved into the domain with boundary tests; the reserve endpoint and the
  browse list both use it.
- **The two-strike ban existed in the domain but nothing called it** (2026-07-28). Wiring it in
  exposed a race: an admin ban could miss a reservation created at the same instant. Fix: the
  buyer row is read `FOR SHARE` during reserve, the ban cancels open reservations through a new
  `ADMIN_CANCEL` event, and automatic bans take a per-buyer advisory lock.
- **Admin reversal of dispute decisions**: override events whose effects compensate the earlier
  ones with new rows, never edits.

## 7. Verification, and a finding during publication prep

The current guarantees and their tests are listed in
[engineering-highlights.md](engineering-highlights.md#1-the-reservation-state-machine-a-functional-core).
Two items were added while preparing this repository for publication, after an audit of the code
against `CLAUDE.md`:

- The rule "a re-delivered event has no side effects" was not fully true: the state machine
  returned the same status, but the service still bumped `updated_at` and appended a duplicate
  event row. The tempting fix, "skip writes when the status did not change", would have dropped a
  real decision (an admin ruling for the venue keeps `NO_SHOW`). The state machine now marks
  re-deliveries explicitly as replays, and the service writes nothing for them.
- A fault-injection test now makes the last write of a reservation fail (a trigger in the test
  database), sends the reservation through the real endpoint, and checks that the bag count and
  the reservation roll back. It fails if the service stops using a transaction.

*(retrospective)* The pattern across the history is that the domain rules held up well and most
defects were at the edges: locking, transaction scope, and side effects around the pure core. That
is where review and database-level tests found problems that unit tests of the domain could not.
