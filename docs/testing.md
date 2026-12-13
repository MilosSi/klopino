# Testing

Tests are written before the code they cover, and scenario tests are named after the product
spec (`S1_…` to `S9_…`, see [product-rules.md](product-rules.md)), so a failing test points at
the rule it protects.

## Layers

| Layer | Where | Runner | Needs |
|---|---|---|---|
| Domain rules | `packages/domain/src/**/*.spec.ts` | Vitest, with coverage thresholds | nothing |
| Contracts | `packages/contracts/src/**/*.spec.ts` | Vitest | nothing |
| API units | `apps/api/src/**/*.spec.ts` | Vitest (swc, for decorator metadata) | nothing |
| Database constraints | `packages/db/src/*.spec.ts` | Vitest | Postgres |
| API end-to-end | `apps/api/test/*.e2e-spec.ts` | Vitest + supertest against the real Nest app | Postgres |
| Web and website | `apps/web/src`, `apps/website/app` | Vitest + Testing Library (jsdom) | nothing |
| Mobile | `apps/mobile/src` | Jest (`jest-expo`) + React Native Testing Library | nothing |
| Scenarios in a browser | `apps/e2e/tests` | Playwright, 360 px wide | API, web app, Postgres |
| Native buyer app | `apps/mobile/maestro` | Maestro on an Android emulator | experimental, manual |
| Reserve race under load | `apps/e2e/load/reserve-race.mjs` | plain Node script | a running API |

### Domain

The state machine, deadlines, strikes, limits, billing periods, pricing, trial and permission
rules are pure functions, so they are tested exhaustively without I/O: every allowed and refused
transition, re-delivery of every event, the exact cutoff instant on both sides, a
daylight-saving-time date, and month and year boundaries for billing. `pnpm test` in
`packages/domain` fails if coverage drops below the measured level (98% statements, 96%
branches, 99% functions, 97% lines; the gaps are mostly unreachable `assertNever` fallbacks).

### API end-to-end

The e2e suites boot the real `AppModule` and talk HTTP. Each endpoint has at least a happy path,
an authorization failure and a validation failure. Every venue-, chain- and buyer-scoped
endpoint is also called with someone else's token, with a lower role, and with expired or forged
tokens; a resource outside the caller's scope must answer 404.

Some properties are only meaningful against Postgres, so they are tested there:

- the sold-out race: concurrent reservations on the last bag, exactly one succeeds;
- concurrent events on one reservation apply one after the other;
- a failure injected after the bag decrement rolls the whole reservation back;
- an invoice total equals the sum of its billing items, including dispute corrections;
- partial unique indexes, `CHECK` constraints and `RESTRICT` foreign keys reject bad rows.

### Scenarios in a browser

Playwright drives the venue panel and the admin panel at a phone-sized viewport against the real
API and a fresh database. Buyer actions go through the API, since the buyer app is native. The
scenarios cover reserve-and-confirm (S1), the billing path (S2/S3), no-show (S4), on-time and
late cancel (S5, S6), all three dispute outcomes (S7a–c), the strike ban (S8), the phone lookup
(S9), and a day with several bag categories.

### Native app

`apps/mobile/maestro` holds flows for the buyer's main path on the real Android build. The CI
workflow for it is manual and marked experimental: its last runs failed while the emulator
booted without hardware acceleration, and the fix in the workflow has not been confirmed on CI.

## Running the tests

```bash
pnpm test        # unit and component tests in every package (no database)
pnpm test:db     # database constraint tests + API e2e, against the test database
pnpm test:e2e    # Playwright scenarios (builds nothing; run `pnpm build` first)
```

`pnpm test:db` and `pnpm test:e2e` migrate the test database first. Playwright needs a browser:
`pnpm --filter @so/e2e exec playwright install chromium`.

### The test database

Suites that write to the database truncate their tables between cases, so they are kept away
from any database that matters:

- they connect only to `TEST_DATABASE_URL` (there is no fallback to `DATABASE_URL`), which must
  name a database ending in `_test`, on a local host, and different from `DATABASE_URL`;
- before every truncate, the live connection is asked which database it is connected to;
- `NODE_ENV=production` refuses all of it.

The rules are in `packages/db/src/testing.ts`. Locally, `docker compose up -d` creates a separate
`klopino_test` database and role next to the development database; copy `.env.test.example` to
`.env.test` to point the suites at it.

## In CI

`.github/workflows/ci.yml` runs on every pull request and on `main`:

| Job | Runs |
|---|---|
| verify | lint (including the mobile app), format check, typecheck (including `scripts/`), unit tests, build, i18n checks, `pnpm audit --audit-level=high` |
| db | `pnpm test:db` against a disposable Postgres service |
| e2e | Playwright against a disposable Postgres service |
| secrets | gitleaks over the full history, with a pinned and checksum-verified binary |
| dependency-review | on pull requests |
