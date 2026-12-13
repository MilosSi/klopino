# Engineering highlights

A guided tour for reviewers: seven places where the code had to get something non-obvious right,
what a straightforward version would have got wrong, and where to read the implementation and
its tests. Background on the product is in [product-rules.md](product-rules.md) and on the
overall structure in [architecture.md](architecture.md).

## 1. The reservation state machine: a functional core

**Problem.** A reservation's status decides whether a venue is billed, whether a buyer gets a
strike, and whether a bag goes back on sale. It is changed by buyers, venue staff, admins and a
scheduled job, with deadlines measured from a pickup window in local time.

**Why the obvious version fails.** Status updates scattered across services drift apart: one
path forgets the strike, another bills twice when a request is retried, a third accepts a
confirmation after the deadline because it compared local times.

**Solution.** One pure function decides every transition:
[`transition(state, event, ctx)`](../packages/domain/src/reservation/transition.ts). It knows
nothing about the database. It returns the next status and a list of effects as data, for example
`[ISSUE_STRIKE, PUSH_NO_SHOW_QUESTION]`. The API is the imperative shell: it loads the row with a
lock, calls `transition`, and applies the result in one transaction
([`reservation.service.ts`](../apps/api/src/reservation/reservation.service.ts),
[`apply-effects.ts`](../apps/api/src/reservation/apply-effects.ts)).

Details worth looking at:

- Deadlines are plain UTC arithmetic in
  [`deadlines.ts`](../packages/domain/src/reservation/deadlines.ts); local time is converted once
  when the venue enters a window ([`time.ts`](../packages/domain/src/time.ts)).
- Events and effects are discriminated unions, and the `switch` ends in `assertNever`, so a new
  event cannot be added without handling it.
- A dispute resolved for the buyer reinstates the fee as a separate `DISPUTE_CORRECTION`, not as
  an ordinary fee, so the billing history shows what happened.

**Trade-off.** The effect list needs a translation layer into SQL, and the rule "only
`transition` changes status" is a convention the code follows, not something the database can
enforce.

**Verified by** [`transition.spec.ts`](../packages/domain/src/reservation/transition.spec.ts)
(every allowed and refused transition, re-delivery, a daylight-saving date) and
[`deadlines.spec.ts`](../packages/domain/src/reservation/deadlines.spec.ts) (each deadline at the
exact instant). The domain package fails its tests if coverage drops below the measured level.

## 2. Idempotency that leaves no trace

**Problem.** Events are delivered twice in normal operation: a double tap, a retried request
after a timeout, the auto-close job running again, a buyer swipe arriving after the venue already
confirmed.

**Why the obvious version fails.** Returning "success" for a repeated event is easy. The subtle
part is the side effects: an earlier version returned the same status but still appended an event
row and touched `updated_at`, so the event log, which disputes are decided from, showed the same
action twice. Comparing "old status equals new status" is not a fix either: an admin deciding a
dispute for the venue keeps the status `NO_SHOW` and is still a real decision.

**Solution.** The state machine reports a repeat explicitly with `replay: true`, and the caller
then writes nothing at all. The decision is made where the rules are, not inferred by the caller.

**Verified by** the e2e test "a re-delivered event writes nothing: no event row, no updatedAt
bump, no second strike, fee, push or inventory change" in
[`reservation.e2e-spec.ts`](../apps/api/test/reservation.e2e-spec.ts), the concurrent double
swipe in [`buyer-collect.e2e-spec.ts`](../apps/api/test/buyer-collect.e2e-spec.ts), and the
auto-close rerun test.

## 3. Reserving the last bag: concurrency in the database

**Problem.** When an offer goes live, many buyers press "reserve" at once. Each may hold at most
two bags per venue per day (O11), and a buyer being banned at that moment must not end up with a
live reservation.

**Why the obvious version fails.** "Read the remaining count, check it, write count − 1" lets two
requests read the same last bag. Counting a buyer's reservations and then inserting lets two
parallel requests both see one existing reservation and both insert. A ban that cancels open
reservations can miss one created in the same instant.

**Solution** ([`create.ts`](../apps/api/src/reservation/create.ts),
[`inventory.ts`](../packages/db/src/inventory.ts)), all in one transaction:

1. A transaction-scoped advisory lock on buyer + venue + day serialises the O11 count for that
   buyer without locking anyone else.
2. The buyer row is read `FOR SHARE`, so a concurrent ban either waits for this reservation (and
   then cancels it) or is seen as already banned.
3. The bag is taken with one conditional update:
   `… SET bag_count_remaining = bag_count_remaining - 1 WHERE id = $1 AND bag_count_remaining > 0
   RETURNING …`. No row back means sold out; the database settles the race.
4. The reservation is inserted with a random 4-digit code, unique per venue and day through an
   index; a collision retries.
5. The event row is appended. Any failure rolls back all of it, including the decrement.

**Trade-off.** The advisory lock key is a hash of a string, so unrelated keys can in theory share
a lock and wait for each other briefly. That costs a little latency and never correctness.

**Verified by** "exactly one of 10 concurrent reservers wins the last bag"
([`inventory.spec.ts`](../packages/db/src/inventory.spec.ts)), "concurrent reserves by ONE buyer
never exceed the daily limit" and the many-buyers race in
[`reservation.e2e-spec.ts`](../apps/api/test/reservation.e2e-spec.ts), and a fault-injection test
in [`buyer-reserve.e2e-spec.ts`](../apps/api/test/buyer-reserve.e2e-spec.ts): a trigger in the
test database fails the last write of a reservation, the request goes through `POST /reservations`,
and the bag count and the reservations table must be unchanged. The test fails if the service
stops wrapping the steps in a transaction. A
load script ([`reserve-race.mjs`](../apps/e2e/load/reserve-race.mjs)) ran the same race over HTTP
on staging.

## 4. Money that can be recomputed

**Problem.** Venues are invoiced monthly for collected bags and a per-venue base fee, with prices
that change over time, trials, disputes that reverse fees after the fact, and admin overrides of
earlier decisions.

**Why the obvious version fails.** Storing a running total, or editing a fee row when a dispute
changes the outcome, makes the invoice impossible to explain later. Month boundaries computed in
UTC put a sale at 00:30 local time on the 1st into the previous month.

**Solution.**

- Every fee is an append-only `billing_items` row created by a reservation outcome or the monthly
  job. A reversal is a new negative row. Nothing is edited.
- Billing periods are Belgrade calendar months
  ([`billing.ts`](../packages/domain/src/billing.ts)).
- Prices are effective-dated per chain (`chain_pricing`, valid from a period), and the fee model
  can be a fixed amount or a percentage of the bag price, both in integer RSD
  ([`bag-fee.ts`](../packages/domain/src/bag-fee.ts)). A trial waives both fees
  ([`trial.ts`](../packages/domain/src/trial.ts)).
- Before an invoice is issued, its total is recomputed from the billing items and must match.
  Amounts are integers everywhere; no floating point touches money.
- Financial and audit tables use `RESTRICT` foreign keys and `CHECK` constraints, so a bad delete
  or a negative price fails in the database.

**Verified by** the reproducibility test in
[`admin-invoice.e2e-spec.ts`](../apps/api/test/admin-invoice.e2e-spec.ts) (invoice total equals
the sum of its items, including dispute corrections), month-boundary and DST tests in
[`billing.spec.ts`](../packages/domain/src/billing.spec.ts), and
[`financial-integrity.spec.ts`](../packages/db/src/financial-integrity.spec.ts) for the
constraints.

## 5. Tenant isolation without existence leaks

**Problem.** A chain owner must see every venue of the chain, a venue owner only the venues
assigned to them, staff only their venue, and a buyer only their own reservations, across more
than a hundred endpoints.

**Why the obvious version fails.** Fetching a row by id and then checking its owner returns 403
for other tenants' ids, which confirms that the id exists. Taking `venueId` from the request body
trusts the client. Checking permissions in controllers spreads the rules around.

**Solution.**

- Scope comes from the session. Services put it in the query itself:
  `WHERE id = $1 AND venue_id IN (<caller's venues>) AND deleted_at IS NULL`. A row outside the
  scope is simply not found, so the answer is 404.
- Routes that take a chain id are guarded by
  [`chain-scope.guard.ts`](../apps/api/src/auth/chain-scope.guard.ts), which also answers 404 and
  logs the attempt.
- Role assignment goes through one pure function,
  [`canAssignRole`](../packages/domain/src/rbac.ts): nobody can grant a role above their own or
  outside their scope, and only an admin can create an admin.
- Authentication is a global, fail-closed guard; a route is public only when marked so. Admin
  sessions are additionally limited to an IP allowlist by a global guard, so a new admin route
  cannot forget it.

**Verified by** cross-tenant tests for every scoped endpoint, for example the "IDOR: …" cases in
[`venue-reservation.e2e-spec.ts`](../apps/api/test/venue-reservation.e2e-spec.ts) and
[`chain-scope.e2e-spec.ts`](../apps/api/test/chain-scope.e2e-spec.ts), plus
[`global-guard.e2e-spec.ts`](../apps/api/test/global-guard.e2e-spec.ts) and
[`admin-ip-allowlist.e2e-spec.ts`](../apps/api/test/admin-ip-allowlist.e2e-spec.ts).

## 6. Boundaries the build enforces

**Problem.** In a monorepo it is easy for the web app to import a database helper "just this
once", or for a response to start including a column that was added for another feature.

**Solution.**

- ESLint forbids the frontends from importing the database or domain packages and forbids the
  domain package from importing anything in the monorepo
  ([`dependency-direction.mjs`](../packages/config/eslint/dependency-direction.mjs)).
  Business rules reach the clients as data computed by the API.
- Request and response shapes are Zod schemas derived from the Drizzle tables
  ([`packages/contracts`](../packages/contracts/src)). A global pipe validates every input, and a
  global serializer strips every response down to its schema, so a new column stays private
  until someone adds it to a response on purpose.
- `strict` TypeScript with no `any`, no non-null assertions and no `@ts-ignore` in the code base;
  exhaustive switches over every status and event enum.

**Trade-off.** The clients trust the API's output and only type it; they do not validate it
again at runtime.

## 7. Tests that cannot hurt a real database, and deploys that check themselves

**Test database.** The integration suites truncate tables between cases. After an incident where
a test run emptied a development database, destructive suites only connect to
`TEST_DATABASE_URL`, which must name a local `*_test` database different from `DATABASE_URL`, and
every truncate first asks the live connection which database it is on
([`testing.ts`](../packages/db/src/testing.ts), with its own tests in
[`testing.spec.ts`](../packages/db/src/testing.spec.ts)).

**Deploys.** A release runs the migrations as a separate one-shot step, recreates the API only if
they succeeded, and then waits for `GET /health/deep` (database, storage, and the age of every
scheduled job's last successful run) through the real proxy. If that fails, the previous image is
started again ([`remote-deploy.sh`](../deploy/scripts/remote-deploy.sh),
[`health-deep.service.ts`](../apps/api/src/health-deep.service.ts)). The API refuses to start in
production with development settings ([`env.ts`](../apps/api/src/config/env.ts)). Building the
production image locally and running its migration step is how a broken migration path was
caught during the preparation of this repository: the migration config had started importing a
file the image does not ship. A test now pins that config's imports
([`drizzle-config.spec.ts`](../packages/db/src/drizzle-config.spec.ts)).
