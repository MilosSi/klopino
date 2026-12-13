# 0007 — One server, Docker Compose, migrate then swap

Status: accepted; the environment ran as staging and was never launched publicly. The hosting has
since been shut down, and the deploy material in [`deploy/`](../../deploy/) is kept as reference
with placeholders.

## Context

A one-person project, a pilot in one city, and a budget that rules out managed Kubernetes or a separate
database service per environment.

## Decision

- One virtual server runs staging and production side by side as separate Docker Compose
  projects (each with its own Postgres), behind one Caddy instance that terminates TLS and serves
  the static web bundles.
- GitHub Actions builds one API image per commit, pushes it to a registry, and deploys over SSH.
  On the server, `remote-deploy.sh` writes the environment file, pulls the image, runs a one-shot
  `migrate` service, recreates the API only if migrations succeeded, and waits for
  `GET /health/deep` through Caddy. If the check fails it starts the previous image again.
- Staging deploys after green CI on `main`; production deploys on manual dispatch with a required
  reviewer.
- Nightly database dumps to object storage, a scripted restore that refuses to run without an
  explicit confirmation, and uptime monitoring with alerts.

## Consequences

- Cheap and understandable: the whole server can be rebuilt from `deploy/` and the environment
  secrets.
- Migrations are forward-only. A rollback restores the previous image, not the schema, so
  migrations have to be written so the previous release still runs against them (add first,
  remove in a later release).
- Known gaps, accepted for a pilot: a rollback does not revert the static web bundles; one SSH
  deploy key serves both environments; a production deploy can target any ref (the reviewer is
  the check); staging and production share one machine, so a resource problem in one can affect
  the other; dumps are uploaded unencrypted.
- The public copy of this repository contains no deployment workflows.
