# CLAUDE.md — Klopino

Engineering rules for this repository, for human and AI contributors alike. Reviews check changes
against them.

Klopino is a marketplace for surplus food in Serbia. Venues (bakeries, restaurants, markets) sell
"surprise bags" at a fraction of their retail value before closing. Buyers reserve in the mobile
app and **pay at the venue on pickup — there is no in-app payment**. The platform charges a fee per
collected bag (fixed or a percentage of the bag price) plus a monthly fee per active venue, both
priced per chain in the database (`chain_pricing`, effective from a billing period), optionally
waived during a trial, and billed with **one monthly invoice per chain**. The product rules
(decisions O1–O15, scenarios S1–S9) are in `docs/product-rules.md`; the structure is in
`docs/architecture.md`.

## 1. Glossary — code ↔ UI

Code identifiers are English. UI copy is Serbian (plus English and Russian translations). Never mix
directions.

| Code (entities, enums, vars) | Serbian UI copy |
|---|---|
| `Venue` | lokal (never „objekat", „prodavnica", „restoran" generically) |
| `Bag` / `BagOffer` | kesa |
| `Pickup` / `collect` | preuzimanje (never „pickup" in UI) |
| `Reservation` | rezervacija |
| `Strike` | strajk |
| `Dispute` | spor |
| `Chain` | lanac |
| `PickupWindow` | prozor preuzimanja |

**Raw enum or API values never appear in the UI.** Every status shown to a user goes through the
i18n layer. `NO_SHOW` rendered as "NO_SHOW" in a UI string is a bug.

## 2. i18n and copy

- Every app ships in three locales: **sr (default), en, ru**. Web uses i18next with per-area
  namespaces (common / venue / admin); mobile, website and emails have their own catalogues.
  Translations live as JSON values.
- No hardcoded user-visible strings in components, in any language.
- Serbian strings use correct diacritics (č, ć, š, ž, đ). Russian strings are Cyrillic.
- CI gates: `scripts/check-diacritics.mjs` (Serbian values that look ASCII-only),
  `scripts/check-cyrillic.mjs` (Latin-only Russian values), and a key-parity check across the
  three locales.
- Dates and numbers are formatted per locale (`sr-Latn-RS`, `en-GB`, `ru-RU`). Currency is shown
  as `400 RSD`, through the one formatter per app; amounts are integers everywhere.

## 3. Monorepo layout (Turborepo + pnpm)

All folder, file, package and code identifiers are English. Serbian exists only inside i18n JSON
values and seed data.

```
apps/
  api/       NestJS — the only app that touches the database
  web/       React (Vite) — venue and admin panels, mobile-first
  mobile/    Expo React Native — the buyer app; same API
  website/   React Router, prerendered marketing site
  e2e/       Playwright scenarios against real services; load script
packages/
  domain/    Pure business logic: state machine, deadlines, strikes, limits, billing math, RBAC.
             No framework imports, no I/O.
  db/        `@so/db/schema` (Drizzle tables, shareable shape metadata),
             `@so/db/client` + queries + migrations (backend only), test-database guard
  contracts/ Zod schemas + inferred types for every API boundary, derived from the schema
             with drizzle-zod
  config/    Shared tsconfig, ESLint, Prettier
deploy/      Reference deployment (Docker, Compose, scripts) with placeholders
scripts/     CI checks and dev seed scripts (type-checked by `pnpm typecheck`)
```

**Dependency direction (lint-enforced):**
- `domain` imports nothing from the monorepo.
- `api` imports `domain`, `db` and `contracts`.
- `web`, `mobile` and `website` import `contracts` only — never `@so/db` (any subpath) or
  `@so/domain`. The only database code that can reach a browser is the pg-core shape metadata
  pulled in by `contracts` (no client, no queries). Business rules are exposed by the API as data
  (`cancellableUntil`, `noShowFlagged`, `manageable`, …), never re-implemented client-side;
  `contracts` re-exports only enums and a couple of pure display helpers from `domain`.
- The Drizzle schema is the source of truth. Enums originate in `@so/domain`, are used by `@so/db`
  for `pgEnum`, and are re-exported through `@so/contracts`.

## 4. Engineering rules

### State machine
- In production code, `reservations.status` is decided in exactly one place: `transition()` in
  `packages/domain/src/reservation/transition.ts`, applied by the reservation service in one
  transaction. No other service, controller or job writes `status`. Tests may seed rows in any
  state directly.
- Every transition is validated against the table in `docs/architecture.md`. An invalid
  transition is a typed domain error, never a silent no-op.
- Re-delivering an already-applied event (job rerun, double tap, retried request) returns
  `replay: true` and the caller writes nothing: no status write, no event row, no `updatedAt`
  bump, no fee, strike or notification.

### Time
- Instants are stored as `timestamptz` (UTC) — never local wall-clock time, never a timestamp
  as a string. Calendar days use `date`; billing periods are `YYYY-MM` text keys.
- Pickup windows are entered in local time (Europe/Belgrade) and converted once, at the edge. All
  comparisons and deadlines (cancel cutoff = window start − 2 h, no-show deadline = window end +
  60 min, dispute deadline = no-show + 24 h) are computed in UTC in `domain`, with tests at the
  exact boundary and on a DST-transition date.
- The server clock is authoritative. Client timestamps (e.g. swipe time) are recorded as
  metadata.

### Money and billing
- Amounts are integer minor units (RSD). No floats for money. Money names are currency-neutral
  (`amount`, `price`, `total`, `monthlyFeePerVenue` — never `amountRsd`).
- `billing_items` rows are derived from reservation outcomes and the monthly fee job, and are
  never edited. A dispute decision creates a correction row; a reversal creates a negative row.
- An invoice's total must equal the sum of its billing items, recomputed before issue. A test
  asserts it.

### Concurrency and integrity
- Inventory is decremented atomically in the database:
  `UPDATE … SET remaining = remaining - 1 WHERE id = ? AND remaining > 0 RETURNING …`. Zero rows
  means sold out. Never read-then-write a count in application code.
- Multi-step writes (create reservation + decrement + event row) run in one transaction.
  Notifications run after commit (`inTransaction` / `AfterCommit`), at most once.
- Business limits are enforced in the domain and backed by the database (unique constraints,
  `CHECK`s, locks), e.g. the O11 daily limit is counted under an advisory lock.
- Every reservation state change appends a `reservation_events` row (who, what, when, source).
  Disputes are decided from this log.
- **Soft delete.** Business tables carry `createdAt` / `updatedAt` / `deletedAt`; a delete sets
  `deletedAt`. Reads filter `deletedAt IS NULL` through `notDeleted()`; including deleted rows is
  explicit. Unique constraints are partial (`WHERE deleted_at IS NULL`). Reservations, billing
  items and audit rows are never deleted. The exceptions are technical tables pruned by a hard
  delete: expired refresh tokens and old `cron_runs` rows.

### API and validation
- Every request is validated against a Zod schema from `contracts` (global pipe) and every
  response is whitelisted through its output schema (global serializer). Nothing typed `any`
  crosses the boundary. The frontends use the same types but do not re-parse responses at
  runtime.
- Controllers are transport only: validate input → call one service method → map to output. A
  controller with an `if` about business state is in the wrong layer.
- Database rows are never returned from a controller; output schemas list fields explicitly.
- Errors are typed. No empty `catch`. Domain errors map to stable error codes the clients
  translate.

### Security and privacy
- **No enumerable ids.** Public ids are UUIDv7. No sequential integer appears in a URL, payload
  or reservation reference.
- **Authorization on every resource.** Roles: `BUYER`, `VENUE_STAFF`, `VENUE_OWNER`,
  `CHAIN_OWNER`, `ADMIN`, enforced by global guards (authentication is fail-closed) and
  per-route `@Roles`. The caller's scope (chain, assigned venues, buyer id) always comes from the
  session. An id taken from a route parameter is only used together with that scope, in the
  query itself (`WHERE id = ? AND <scope> AND deleted_at IS NULL`): a resource outside the scope
  is a 404, not a 403. A `CHAIN_OWNER` is scoped to every venue of its chain; `VENUE_OWNER` /
  `VENUE_STAFF` to their active `user_venues` assignments.
- Role assignment is anti-escalation, decided by `canAssignRole` in `@so/domain`: an `ADMIN` may
  assign any role and is the only actor that can create an `ADMIN`; a `CHAIN_OWNER` assigns
  `CHAIN_OWNER` / `VENUE_OWNER` / `VENUE_STAFF` within its chain; a `VENUE_OWNER` assigns
  `VENUE_OWNER` / `VENUE_STAFF` for its own venues; `VENUE_STAFF` assigns nothing. An `ADMIN` is
  platform-scoped (`chain_id IS NULL`, database `CHECK`); the first one is created by a script.
- **Cross-tenant tests are mandatory for every scoped endpoint**, written with the endpoint:
  another venue's or chain's token, another buyer's token, a lower role, expired and forged
  tokens.
- Buyers sign in with email + password (argon2id); email verification gates reserving, not
  browsing. The phone number is required, unverified and not unique. Buyers get a bearer access
  token and a rotating refresh token. Venue and admin sessions use httpOnly, `SameSite=Lax`
  cookies (`Secure` in production) with short-lived access tokens and rotating refresh tokens.
  Refresh-token reuse revokes the whole token family. Admin sessions can be restricted to an IP
  allowlist (`ADMIN_IP_ALLOWLIST`, global guard).
- Transport: helmet, a strict CORS allowlist per client origin, a global rate limit plus stricter
  limits on auth and dispute routes, body size limits.
- No personal data in logs or error messages (phones masked as `+3816•••••12`, emails masked).
  Clients get stable error codes and a request id, never a stack trace. No secrets in the repo;
  configuration is validated at boot and the API refuses to start in production with development
  values.
- Admin actions (dispute decisions, venue suspension, bans, invoices, staff changes) are recorded
  in `audit_events`.
- Supply chain: lockfile-only installs, `pnpm audit` in CI, dependency review on pull requests,
  gitleaks over the full history.

### TypeScript
- `strict: true` everywhere. Forbidden: `any`, `as any`, non-null assertions (`!`), `@ts-ignore`.
- Exhaustive `switch` over status and event enums ends in `assertNever`, so adding a value breaks
  compilation where it matters.
- No premature abstraction: no generic base services, no options nobody asked for.

### Logging (pino)
- Structured JSON through one injected pino logger. No `console` (a lint error).
- Every request has a `requestId`, bound to all of its log lines and returned in error responses.
  User ids are logged on the events that need them (transitions, denials, admin actions).
- Logged: every state transition (reservation id, from → to, actor), every role or chain-scope
  denial (`authz.denied`), every job run with counts, every billing item, email and storage calls
  with latency.
- Never logged: passwords, tokens, pickup codes, full phone numbers, presigned URLs. Redaction
  paths are configured centrally.
- `debug` is for local work; `info` for business events; `warn` for recoverable anomalies
  (rate-limit hits, suppressed re-deliveries); `error` needs a human.
- Logs are for operators; `reservation_events` and `audit_events` are the business record.

## 5. Testing (TDD)

- Red → green → refactor. A test is written and seen failing before the code it covers.
- Scenario tests are named after the spec, `S1_…` to `S9_…`.
- `packages/domain` covers every transition, deadline, strike rule, limit and billing calculation,
  including a DST date, the exact cutoff, re-delivery and the sold-out race. Its test run fails
  below the coverage measured when the threshold was set.
- API integration tests per endpoint: happy path, authorization failure, validation failure.
- Destructive suites run only against a local `*_test` database named by `TEST_DATABASE_URL`
  (`packages/db/src/testing.ts`); never point them at a development database.
- Playwright runs the scenario matrix against the real API and web app in CI. The native-app
  (Maestro) workflow is manual and experimental.

## 6. Workflow

- Plan → test first → implement → review. Do not skip review.
- Conventional commits, small and atomic. Every commit leaves lint, typecheck and tests green;
  run typecheck, not only the tests, before committing.
- When a product rule is unclear, the answer is in `docs/product-rules.md`. If it is not there,
  stop and ask — do not invent product behaviour.
- Larger decisions are recorded in `docs/adr/`.
