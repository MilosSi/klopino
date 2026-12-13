# Klopino

A marketplace for surplus food. Bakeries, restaurants and markets sell "surprise bags" of food
they would otherwise throw away, at a fraction of the retail price, shortly before closing. Buyers
reserve a bag in a mobile app and pay for it at the venue when they pick it up; the platform bills
the venues a per-bag fee once a month.

Klopino is an independent engineering project built for the Serbian market. It reached a staging
environment and was not launched commercially: there were no customers and no production traffic.
The repository is public for inspection as part of a professional portfolio
([NOTICE](NOTICE)).

| Venue panel: business overview | Venue panel on a phone: today's pickups | Admin: disputes |
|---|---|---|
| ![Venue business overview](docs/screenshots/venue-overview.png) | ![Day screen on a 390px phone](docs/screenshots/venue-day-phone.png) | ![Admin dispute queue](docs/screenshots/admin-disputes.png) |

| Buyer app: offers nearby | Buyer app: an active reservation | Marketing website |
|---|---|---|
| ![Buyer app offer list](apps/website/app/images/app-feed.png) | ![Buyer app reservation with pickup code](apps/website/app/images/app-reservation.png) | ![Website home page](docs/screenshots/website-home.png) |

All screenshots show synthetic demo data. The UI is in Serbian, its default language; English
and Russian are built in. The buyer-app screenshots were taken from the app running on Expo web.

## What is worth a look

The product depends on getting a few things exactly right. Each item links to a longer
explanation in [docs/engineering-highlights.md](docs/engineering-highlights.md).

- **One pure state machine owns the reservation lifecycle.** Buyers, venue staff, admins and a
  scheduled job all change reservations; one function decides every transition and returns its
  side effects as data, and the API applies them in a single transaction
  ([`transition.ts`](packages/domain/src/reservation/transition.ts)).
- **Concurrency is settled in the database.** The last bag goes to exactly one buyer through a
  conditional `UPDATE … RETURNING`; per-buyer limits are serialised with an advisory lock; a
  fault-injection test proves a failed reservation leaves nothing behind
  ([`create.ts`](apps/api/src/reservation/create.ts)).
- **Money can be recomputed.** Fees are append-only rows derived from outcomes; reversals are new
  rows; an invoice must equal the sum of its items before it is issued; billing months follow
  local time ([`billing.ts`](packages/domain/src/billing.ts)).
- **Tenant isolation without existence leaks.** Scope comes from the session and is part of every
  query, so another tenant's id is a 404; every scoped endpoint has cross-tenant tests.
- **Boundaries the build enforces.** The frontends cannot import database or domain code (lint
  rule); API input and output go through Zod schemas derived from the database schema, and
  responses are stripped to their schema.
- **Tests at the right level.** Exhaustive unit tests of the pure rules, API tests against a real
  Postgres, and the product scenarios in a real browser on a phone-sized screen.

## Architecture

```mermaid
flowchart LR
  buyer([Buyer]) --> mobile["apps/mobile<br/>Expo React Native"]
  staff([Venue staff, owners, admins]) --> web["apps/web<br/>React + Vite"]
  visitor([Visitor]) --> website["apps/website<br/>prerendered site"]

  mobile -- "HTTPS, bearer tokens" --> api
  web -- "HTTPS, httpOnly cookies" --> api
  website -- "contact form" --> api

  subgraph api["apps/api — NestJS"]
    direction TB
    http["guards · Zod validation · controllers"] --> services["services + scheduled jobs"]
  end

  services --> domain["packages/domain<br/>pure rules"]
  services --> db["packages/db<br/>Drizzle"]
  db --> pg[(PostgreSQL)]
  services --> s3[(S3-compatible storage)]
  services --> smtp[SMTP]
  services --> push[Expo push]

  contracts["packages/contracts<br/>Zod schemas"] -.-> mobile
  contracts -.-> web
  contracts -.-> website
  contracts -.-> api
```

The API is the only process that talks to the database. The frontends depend on
`packages/contracts` only; business rules reach them as data from the API. Details, the data
model, the state table and the permission matrix are in
[docs/architecture.md](docs/architecture.md).

## Technology

TypeScript everywhere, in a pnpm + Turborepo monorepo.

| Area | Stack |
|---|---|
| API | NestJS 11, Drizzle ORM, PostgreSQL 17, Zod (nestjs-zod), pino, argon2 |
| Web panel | React 19, Vite, TanStack Query, React Router, Tailwind CSS, i18next |
| Buyer app | Expo (React Native), Expo Router, NativeWind, TanStack Query |
| Website | React Router (prerendered), Tailwind CSS |
| Tests | Vitest, Testing Library, Jest (mobile), supertest, Playwright |
| Local services | Docker Compose: Postgres, Mailpit (email), MinIO (S3) |

## Repository layout

```
apps/
  api/        NestJS API: the only database client; scheduled jobs
  web/        venue panel (/venue) and admin panel (/admin)
  mobile/     buyer app (Expo)
  website/    marketing site
  e2e/        Playwright scenarios and a load script
packages/
  domain/     pure business rules
  db/         schema, migrations, atomic queries, test-database guard
  contracts/  Zod schemas and types for every API boundary
  config/     shared TypeScript, ESLint and Prettier settings
deploy/       reference deployment (Docker, Compose, scripts) with placeholders
docs/         architecture, product rules, ADRs and the other documents below
scripts/      CI checks and dev seed scripts
```

## Running it locally

You need Node 24 (`.nvmrc`), pnpm 11 (`corepack enable`) and Docker. Nothing else: no accounts,
no paid services, no access to private infrastructure.

```bash
pnpm install
pnpm dev:setup   # env files, docker compose, migrations, demo data (safe to re-run)
pnpm dev         # API on :3000, web panel on :5173, website on :5174
```

`pnpm dev:setup` never overwrites a file or deletes data. It seeds demo data only into an empty
database.

| Open | Sign in as | Password |
|---|---|---|
| http://localhost:5173 (venue panel, chain owner) | `owner@pekaraprimer.test` | `klopino-dev-123` |
| http://localhost:5173 (venue panel, staff) | `radnik@pekaraprimer.test` | `klopino-dev-123` |
| http://localhost:5173 (admin panel) | `admin@klopino.example` | `changeme-dev-admin` |
| Buyer app | `demo@klopino.example` | `klopino-demo-123` |

Emails the API sends (verification, password reset, invoices) land in Mailpit at
http://localhost:8025. Uploaded photos go to MinIO (console at http://localhost:9001,
`minioadmin` / `minioadmin`).

**Buyer app.** Run `pnpm --filter @so/mobile start` and press `w` to open it in the browser on
:8081, which is how it was checked for this release. On an Android emulator, set
`EXPO_PUBLIC_API_URL=http://10.0.2.2:3000` in `apps/mobile/.env` (see its `.env.example`). Push
notifications need a development build with an EAS project id, which is not configured here, so
the API runs with a mock push provider.

### Troubleshooting

- **`pnpm dev:setup` cannot reach Docker**: start Docker first; the script needs
  `docker compose`.
- **A port is taken** (5432, 3000, 5173, 5174, 8025, 9000): stop the other process. The website
  takes 5174 only because the web panel already holds 5173.
- **Sign-in fails after several quick attempts**: authentication is rate-limited to five attempts
  per minute per address (HTTP 429), also locally. Wait a minute.
- **`TEST_DATABASE_URL is not set`** from `pnpm test:db` or `pnpm test:e2e`: copy
  `.env.test.example` to `.env.test` (`pnpm dev:setup` does this). The guard refuses any database
  that is not a local `*_test` database.
- **The buyer app on Expo web cannot reach the API**: its origin (`http://localhost:8081`) must be
  in `CORS_ORIGINS` in `apps/api/.env`; the example already lists it.
- **Starting over**: `docker compose down -v` deletes the local databases and stored files, then
  `pnpm dev:setup` builds them again. It is the only command here that deletes data, so it is
  never run for you.

## Tests

```bash
pnpm test        # unit and component tests, no database needed
pnpm test:db     # database constraints and API integration tests
pnpm build && pnpm test:e2e   # Playwright scenarios against the real API and web app
pnpm lint && pnpm typecheck && pnpm i18n:check
```

The database suites use a separate `klopino_test` database that `docker compose` creates, and
refuse to run against anything else. See [docs/testing.md](docs/testing.md).

## Known limitations

- Not launched: no production traffic, so nothing here is proven at scale. The reserve race was
  load-tested on staging only.
- One API instance is assumed: scheduled jobs and the rate limiter run in-process
  ([ADR 0004](docs/adr/0004-single-instance.md)).
- Push notifications are sent after commit, at most once; there is no outbox
  ([ADR 0005](docs/adr/0005-notifications-after-commit.md)). A priority-token reservation and the
  token's consumption are committed in two steps, so a crash between them can leave the token
  usable again.
- The frontends trust the API's response schemas and do not re-validate responses at runtime.
- An automatic dispute win trusts the location the buyer's phone sends; it is not verified
  server-side ([product-rules.md](docs/product-rules.md#s7--dispute-flow)).
- The buyer app's map tab is a placeholder; offers are browsed as a list sorted by distance.
- The native-app end-to-end workflow (Maestro) is manual and experimental; its last CI runs
  failed while the emulator booted.
- Signing out of the web panel while offline cannot clear its httpOnly cookies.
- The deployment in `deploy/` is a reference: the hosting is shut down and the deployment
  workflows are not part of this repository ([docs/operations.md](docs/operations.md)).

## Documentation

| Document | What it covers |
|---|---|
| [docs/engineering-highlights.md](docs/engineering-highlights.md) | A guided tour of the hardest parts, with code and tests |
| [docs/architecture.md](docs/architecture.md) | Components, request flow, data model, state machine, permissions |
| [docs/product-rules.md](docs/product-rules.md) | The product decisions and scenarios the code implements |
| [docs/testing.md](docs/testing.md) | Test layers, the test database, CI |
| [docs/operations.md](docs/operations.md) | How it was deployed, monitored, backed up |
| [docs/development-process.md](docs/development-process.md) | A case study: the reservation lifecycle from rules to verified code |
| [docs/adr/](docs/adr/) | Architecture decision records |
| [CLAUDE.md](CLAUDE.md) | The engineering rules every change is held to |

## How it was built

Klopino was developed as an independent engineering project using an AI-assisted,
specification-driven workflow. Architectural decisions, implementation constraints, testing
requirements and code reviews guided the development process. Selected engineering decisions and
development artifacts are included in the repository: the rules in [CLAUDE.md](CLAUDE.md), the
decision records, and the case study in
[docs/development-process.md](docs/development-process.md).

## Notice

Copyright (c) 2026 Miloš Simić. All rights reserved. This repository is public for inspection as
part of a professional portfolio; it is not open source and no licence is granted
([NOTICE](NOTICE)). Third-party components and assets are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
