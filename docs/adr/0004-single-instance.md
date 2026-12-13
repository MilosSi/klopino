# 0004 — One API instance runs the scheduled jobs and the rate limiter

Status: accepted for the scale the project was built for.

## Context

The product needed a handful of scheduled jobs (auto-close reservations, publish offers from
templates, generate invoices, send reminders) and rate limiting on authentication and uploads.
Expected load was one city at a time.

## Decision

Run them inside the API process: `@nestjs/schedule` for the jobs and the NestJS throttler with
its default in-memory store. Deploy one API instance per environment.

## Consequences

- No queue, scheduler service or Redis to operate.
- The jobs are written to be safe if they ever run twice: reservation outcomes go through the
  state machine (a second auto-close is a no-op), offers and invoices are protected by unique
  indexes, and reminders by the push sender's ledger. Each run is recorded in `cron_runs`, and
  `GET /health/deep` reports a job whose last successful run is too old.
- Running more than one instance would fire every job once per instance (still correct, but
  wasteful) and give each instance its own rate-limit counters (effectively multiplying the
  limits). Scaling out needs a shared throttler store and either a lock per job or a dedicated
  worker. The load test of the reserve race (`apps/e2e/load/`) was run against one instance.
