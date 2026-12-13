# Architecture

Klopino is a TypeScript monorepo (Turborepo + pnpm) with one backend, three clients and shared
packages. This page describes how the pieces fit and where each guarantee lives in the code. The
product rules it implements are in [product-rules.md](product-rules.md); the reasoning behind the
larger choices is in [adr/](adr/).

## Components

```
                 ┌──────────────┐   ┌──────────────┐   ┌──────────────┐
 buyers ────────►│ apps/mobile  │   │   apps/web   │◄──│ venue staff, │
                 │ Expo RN app  │   │ venue + admin│   │ owners,admins│
                 └──────┬───────┘   └──────┬───────┘   └──────────────┘
          bearer tokens │                  │ httpOnly cookies
                        ▼                  ▼
                 ┌─────────────────────────────────┐      ┌───────────────┐
                 │            apps/api             │─────►│ PostgreSQL    │
                 │ NestJS, the only database client│      └───────────────┘
                 │ + in-process scheduled jobs     │─────► S3-compatible storage
                 └─────────────────────────────────┘─────► SMTP, Expo push
                                   ▲
                 apps/website ─────┘ (static marketing site; one public form)
```

| Path | What it is |
|---|---|
| `apps/api` | NestJS 11 HTTP API. The only process that touches the database. Also runs the scheduled jobs. |
| `apps/web` | React 19 + Vite. The venue panel (`/venue`) and the admin panel (`/admin`), mobile-first. |
| `apps/mobile` | Expo React Native buyer app. Uses the same API as the web app. |
| `apps/website` | React Router, prerendered marketing site in three languages. |
| `apps/e2e` | Playwright scenarios (S1–S9) against the real API, web app and a disposable Postgres. |
| `packages/domain` | Pure business logic: reservation state machine, deadlines, strikes, limits, billing math, permissions. No framework imports, no I/O. |
| `packages/db` | Drizzle schema (`@so/db/schema`), the client, atomic inventory queries, soft-delete helper, migrations, test-database guard. |
| `packages/contracts` | Zod schemas and TypeScript types for every API request and response, derived from the Drizzle schema with drizzle-zod. |
| `packages/config` | Shared tsconfig, ESLint and Prettier settings. |

The `@so/` package scope is a leftover of the project's working title and is kept as is.

### Dependency direction

```
domain  ◄──  db  ◄──  contracts  ◄──  web, mobile, website
   ▲          ▲           ▲
   └──────────┴───────────┴──────────  api
```

- `domain` imports nothing from the monorepo.
- `api` imports `domain`, `db` and `contracts`.
- The frontends import `contracts` only. They never import `@so/db` or `@so/domain`: business
  rules reach them as data from the API (for example `cancellableUntil`, `noShowFlagged`,
  `manageable`). `contracts` re-exports the domain enums and two small pure helpers the clients
  use for display (`belgradeDateISO`, `cancelReasonRequiresNote`).

Both rules are ESLint errors (`packages/config/eslint/dependency-direction.mjs`), applied to the
web app, the website and the mobile app.

## A request through the API

1. **Transport hardening** (`apps/api/src/bootstrap.ts`): helmet, a CORS allowlist per client
   origin, body size limits, `trust proxy` only when configured.
2. **Request id**: every request gets an id (an incoming `X-Request-Id` is accepted only if it is
   well-formed). It is bound to the request's log lines and returned in every error response.
3. **Global guards** (`apps/api/src/app.module.ts`), in order:
   - rate limiting (global, with stricter limits on auth and dispute routes);
   - authentication, fail-closed: every route needs a valid token unless marked `@Public()`;
   - the admin IP allowlist, applied to every ADMIN session when configured;
   - role check (`@Roles(...)`).
4. **Validation**: a global Zod pipe validates body, query and params against the route's input
   DTO from `contracts`.
5. **Controller → one service method.** Controllers only parse, call and map.
6. **Resource scoping in the query.** The service resolves the caller's scope from the session (a
   chain owner's chain, a venue user's active venue assignments, a buyer's own id) and puts it in
   the `WHERE` clause, together with the id from the URL. A row outside the scope is not found,
   so the response is 404 rather than 403 and does not reveal that the resource exists.
7. **Response whitelisting**: a global serializer passes every response through the route's
   output schema, so a new database column never leaks through an endpoint by accident.
8. **Errors**: domain errors map to a stable `code` and HTTP status
   (`apps/api/src/common/domain-exception.filter.ts`). Clients translate the code; no message or
   stack trace reaches them. Unknown errors are reported with secrets and personal data scrubbed.

The frontends type their API responses with the same `contracts` types but do not re-parse them
at runtime; the API's serializer is the enforcement point.

## Authentication

| Who | How |
|---|---|
| Venue staff, owners, admins (web) | Email + password (argon2id). Short-lived access token and rotating refresh token in httpOnly, `SameSite=Lax` cookies (`Secure` in production). |
| Buyers (mobile) | Email + password (argon2id), email verification required before reserving. Bearer access token plus a rotating refresh token kept in the device keychain. |

Refresh tokens are stored hashed and rotate on every use. A password reset revokes all of the
account's sessions; a password change revokes all sessions except the current one. Emails are canonicalised (trimmed, lower-cased) everywhere an
identity is created or looked up, backed by a unique index on the canonical form.

## Authorization

Roles: `BUYER`, `VENUE_STAFF`, `VENUE_OWNER`, `CHAIN_OWNER`, `ADMIN`.

| Action | BUYER | VENUE_STAFF | VENUE_OWNER | CHAIN_OWNER | ADMIN |
|---|---|---|---|---|---|
| Browse, reserve, cancel, swipe, dispute, rate | own | — | — | — | — |
| Today's reservations: confirm pickup, mark no-show, adjust today's bags | — | own venue | own venues | chain venues | — |
| Offer templates, venue profile, locations | — | — | own venues | chain venues + chain default | ✓ |
| Monthly statements and invoices | — | — | own venues | chain venues | ✓ |
| Staff accounts and venue assignments | — | — | own venues | chain venues | ✓ |
| Chain settings and performance | — | — | — | own chain | ✓ |
| Chains, disputes, buyers, invoices, platform staff | — | — | — | — | ✓ |

Role assignment is anti-escalation and decided by one pure function, `canAssignRole` in
`packages/domain/src/rbac.ts`: an admin can assign any role and is the only one who can create
another admin; a chain owner assigns roles inside its chain except `ADMIN`; a venue owner assigns
`VENUE_OWNER` or `VENUE_STAFF` for its own venues only; venue staff assign nothing. The first
admin is created by a one-off script; admins are platform-scoped (`chain_id IS NULL`, enforced by
a database `CHECK`).

Every venue- and chain-scoped endpoint has cross-tenant tests: another venue's or chain's token,
another buyer's token, a lower role, and expired or forged tokens (for example
`apps/api/test/venue-reservation.e2e-spec.ts`, `apps/api/test/chain-scope.e2e-spec.ts`).

## Data model

PostgreSQL, defined in `packages/db/src/schema/` and migrated with drizzle-kit
(`packages/db/migrations/`). The main tables:

| Table | Holds |
|---|---|
| `chains`, `chain_pricing` | A business with one or more venues; its fee model and prices, effective from a billing period. |
| `venues`, `user_venues`, `users` | Locations, staff accounts and their venue assignments. |
| `offer_templates`, `offer_template_lines`, `daily_offers` | Recurring offers (chain default or venue override) and the published offer per venue, day and bag category, with the remaining bag count. |
| `buyers`, `strikes`, `priority_tokens`, `ratings`, follows | Buyer accounts and their history. |
| `reservations`, `reservation_events` | Reservations and their append-only event log (who, what, when, from where). |
| `disputes` | No-show disputes with receipt photo keys. |
| `billing_items`, `invoices` | Derived billing facts and the monthly invoice per chain. |
| `audit_events` | Append-only log of admin actions outside reservations. |
| `cron_runs` | Start, finish and outcome of every scheduled job run. |

Conventions:

- **Ids** are UUIDv7. No sequential id is exposed anywhere.
- **Time** is stored as `timestamptz` (UTC). Pickup windows are entered in local time and
  converted once, at the edge (`packages/domain/src/time.ts`).
- **Money** is integer RSD with no currency in the column names (`amount`, `price`, `total`).
- **Soft delete**: business tables carry `deleted_at`; reads filter it through `notDeleted()`,
  and unique constraints are partial (`WHERE deleted_at IS NULL`) so a deleted account's email
  can be reused. Two technical tables are pruned with a hard delete: expired refresh tokens and
  old `cron_runs` rows. Reservations, billing items and audit rows are never deleted.
- **Constraints in the database**, not only in code: `CHECK`s on amounts and ranges, `RESTRICT`
  foreign keys on financial and audit tables, partial unique indexes, the one-admin-shape check.

## The reservation state machine

`transition(state, event, ctx)` in `packages/domain/src/reservation/transition.ts` is the only
function that decides a reservation's next status. It is pure: it returns the new status and a
list of side effects (`BILL_BAG_FEE`, `ISSUE_STRIKE`, `RESTORE_INVENTORY`, …). The API applies the
result in one database transaction: it locks the reservation row, writes the status, appends a
`reservation_events` row, and applies the effects. Production code writes `reservations.status`
in that one place; tests seed rows in arbitrary states directly.

| From | Event | Guard | To |
|---|---|---|---|
| — | reserve | bag available (atomic), buyer not banned, email verified, < 2 today at this venue (O11), venue serving, window not over | `RESERVED` |
| `RESERVED` | `CANCEL` (buyer) | before window start − 2 h | `CANCELLED_ON_TIME` |
| `RESERVED` | `CANCEL` (buyer) | after that | `CANCELLED_LATE` (+ strike) |
| `RESERVED` | `VENUE_CONFIRM` (code, phone lookup, admin) | until window end + 60 min | `COLLECTED` (+ fee) |
| `RESERVED` | `BUYER_SWIPE` | window start − 15 min … window end + 60 min | `COLLECTED` (+ fee) |
| `RESERVED` | `VENUE_NO_SHOW` | until window end + 60 min | `NO_SHOW` (+ strike) |
| `RESERVED` | `VENUE_CANCEL` | until window end + 60 min | `CANCELLED_BY_VENUE` |
| `RESERVED` | `AUTO_CLOSE` (scheduled job) | none in the function; the job selects only reservations past window end + 60 min | `AUTO_CLOSED` (+ fee) |
| `RESERVED` | `ADMIN_CANCEL` (buyer banned) | — | `CANCELLED_ON_TIME` |
| `NO_SHOW` | `DISPUTE_AUTO_RESOLVE` | dispute sent inside the window with a phone location ≤ 150 m from the venue | `COLLECTED` (+ correction fee, strike removed) |
| `NO_SHOW` | `DISPUTE_RESOLVE_BUYER` (admin) | dispute opened ≤ 24 h after the no-show | `COLLECTED` (+ correction fee, strike removed) |
| `NO_SHOW` | `DISPUTE_RESOLVE_VENUE` (admin) | — | `NO_SHOW` (strike stays) |
| `NO_SHOW` / `COLLECTED` | `DISPUTE_OVERRIDE_BUYER` / `_VENUE` (admin reversal) | the reservation was disputed | the other side, with compensating effects |

Re-delivering an event that has already been applied (a double tap, a retried request, a job
rerun) returns `replay: true`; the caller then writes nothing: no status change, no event row, no
second fee. An event that is not allowed from the current status throws a typed error. The switch
over events ends in `assertNever`, so adding an event without handling it fails to compile.

## Concurrency

- **Inventory** is decremented in one conditional statement:
  `UPDATE daily_offers SET bag_count_remaining = bag_count_remaining - 1 WHERE id = $1 AND
  bag_count_remaining > 0 RETURNING …` (`packages/db/src/inventory.ts`). No row back means sold
  out. Application code never reads and then writes a count.
- **Reserve** runs in one transaction (`apps/api/src/reservation/create.ts`): a transaction-scoped
  advisory lock on buyer + venue + day serialises the O11 count; the buyer row is read
  `FOR SHARE` so a concurrent ban cannot miss the new reservation; the decrement, the insert
  (with a unique per-venue-per-day pickup code, retried on collision) and the event row commit
  together or not at all. A test injects a failure after the decrement and checks that nothing
  persists.
- **Transitions** lock the reservation row `FOR UPDATE`, so two concurrent events on one
  reservation apply one after the other and the second sees the first's result.

## Side effects after commit

Push notifications are queued on the transaction (`AfterCommit` in
`apps/api/src/db/transaction.ts`) and sent only after it commits, so a rolled-back operation never
notifies anyone. The guarantee is at most once: there is no outbox, so a notification is lost if
the process dies between commit and send. See [ADR 0005](adr/0005-notifications-after-commit.md).

## Billing

- Every fee is a `billing_items` row derived from a reservation outcome or from the monthly
  venue fee: `BAG_FEE`, `MONTHLY_FEE`, `DISPUTE_CORRECTION` and its reversal. Rows are never
  edited; a reversal is a new negative row.
- Billing periods are calendar months in Europe/Belgrade (`packages/domain/src/billing.ts`).
- A monthly job generates one draft invoice per chain; an invoice's total must equal the sum of
  its billing items, recomputed from the database before it can be issued
  (`apps/api/test/admin-invoice.e2e-spec.ts`, "reproducibility").
- Prices come from the chain's `chain_pricing` row effective for the period; a venue in its trial
  pays neither fee (`packages/domain/src/trial.ts`).
- Issued invoices are PDFs with a Serbian instant-payment (IPS) QR code
  (`apps/api/src/billing/`).

## Scheduled jobs

In-process `@nestjs/schedule` jobs in the API: auto-close of unconfirmed reservations (every
10 min), hourly auto-publish of offers from templates, monthly invoice generation, and buyer
reminders (pickup window, rating, ban lifted). Each run writes a `cron_runs` row through
`CronHeartbeatService`; `GET /health/deep` reports a job as stale when its last successful run is
older than its limit (`packages/domain/src/cron-health.ts`). Every job is idempotent, through the
state machine, a unique constraint or the push sender's ledger, so a rerun is safe. The jobs assume a single API instance;
see [ADR 0004](adr/0004-single-instance.md).

## Logging and observability

- Structured JSON logs through pino, one logger, no `console` (a lint error).
- Every request's log lines carry its request id. User ids are logged on the events that matter
  (state transitions, authorization denials, admin actions), not bound to every line.
- Redaction is configured centrally: authorization and cookie headers, and passwords, refresh
  tokens, pickup codes and phone numbers in request bodies. Where services log an email or phone
  number, it is masked first.
- Logged: every state transition, every role or chain-scope denial (`authz.denied`), every job
  run with counts, every billing item, and email and storage calls with their latency. A resource
  outside the caller's scope is an ordinary 404 and is not logged as a denial.
- Error reporting (optional, Sentry) uses the same scrubbing.
- `reservation_events` and `audit_events` are the business record that disputes are decided from;
  logs are for operators.

## Internationalisation

All user-facing text in the web app, mobile app, website and emails comes from JSON catalogues
in Serbian (Latin script, default), English and Russian. CI fails on a key missing in any
language, on Serbian text that looks like it lost its diacritics, and on Latin text in Russian
catalogues (`scripts/check-*.mjs`). Raw enum values never appear in the UI.
