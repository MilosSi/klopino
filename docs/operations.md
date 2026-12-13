# Operations

Klopino ran as a staging environment and was prepared for production on one rented server. It
was not launched publicly, and that infrastructure has since been shut down. This page
describes how it was operated; the scripts and configuration are in [`deploy/`](../deploy/),
with host names, addresses and bucket names replaced by placeholders. The trade-offs are in
[ADR 0007](adr/0007-single-server-deployment.md).

## Environments

One virtual server runs two independent Docker Compose stacks, `staging` and `prod`, each with
its own Postgres, plus a shared edge stack: Caddy (TLS, reverse proxy to the API, static hosting
of the web app and the website) and an uptime monitor. Object storage (S3-compatible) holds
uploaded photos, venue logos and database backups; email goes through an SMTP provider.

Non-secret configuration per environment is committed (`deploy/env/*.env`). Secrets live only in
the CI provider's environment settings and reach the server at deploy time over SSH on standard
input, never as command-line arguments. The API validates its whole configuration at start-up
and refuses to boot in production with development values: the local database URL, a missing
JWT secret, mock email or storage providers, the default storage credentials, rate limiting
switched off, or incomplete invoice-issuer details (`apps/api/src/config/env.ts`).

The server itself is set up by an idempotent bootstrap script (`deploy/server/bootstrap.sh`):
Docker, firewall, fail2ban, swap, an unprivileged deploy user. Nobody edits the server by hand;
everything it runs comes from the repository.

## Releasing

1. CI passes on `main`.
2. The deploy workflow builds the API image once per commit and pushes it to a container
   registry, builds the web app and the website for the target environment, and copies the
   static files to the server.
3. On the server, `deploy/scripts/remote-deploy.sh`:
   - writes the environment file from the committed template plus the secrets;
   - pulls the image and runs the one-shot `migrate` service (`drizzle-kit migrate`);
   - recreates the API container only if migrations succeeded;
   - waits for the container to be healthy and for `GET /health/deep` to answer 200 through the
     proxy;
   - on failure, prints the last log lines, starts the previous image again and fails the job.
4. Staging deploys automatically after green CI. Production deploys on manual dispatch of a
   chosen commit and waits for a reviewer's approval.

**Migrations are forward-only.** A rollback restores the previous image, not the schema, so a
release must still run against the next release's migrations: add columns and tables first,
remove them in a later release.

**Rollback** is a deploy of the previous good commit through the same path and the same health
gate. A failed health gate rolls back automatically.

## Health and monitoring

- `GET /` is a liveness check (used by the container health check).
- `GET /health/deep` checks the database, object storage and the scheduled jobs: each job's last
  successful run must be younger than its limit (`packages/domain/src/cron-health.ts`). Any
  failure answers 503.
- An uptime monitor polls `/health/deep`, the web app and the website every minute and sends
  alerts to a chat channel. The alert path was tested by stopping the staging API and watching
  the down and up alerts arrive. An external free monitor watches the server as a whole.
- The nightly backup pings a heartbeat monitor after a successful run; a missing ping raises an
  alert.
- Unhandled errors go to an error tracker with secrets and personal data scrubbed.

## Logs

The API logs JSON lines through pino. Every error response carries a `requestId`, which is how a
user report is matched to log lines: `docker compose logs api | grep <requestId>` in the
environment's directory. A failed migration is in the `migrate` service's log and in the red
deploy job.

## Backups and restore

- **Backup** (`deploy/server/backup.sh`, nightly from cron): `pg_dump -Fc` of each environment,
  uploaded to a private bucket, objects older than 14 days removed, the last two dumps also kept
  on the server. Any error exits non-zero and leaves the heartbeat untouched.
- **Restore** (`deploy/server/restore.sh`): replaces one environment's database with a chosen
  dump (or the latest). It refuses to run without `RESTORE_CONFIRM=<env>`. Take a fresh dump
  first so the restore itself can be undone.
- Dumps are uploaded unencrypted; the bucket is private and has its own key.

## Secrets and rotation

All secrets are rotated by changing them in the CI environment settings and deploying again.
Notes for the ones with side effects:

| Secret | Effect of rotation |
|---|---|
| JWT signing secret | Every session ends; users sign in again. |
| Database password | Change it in Postgres first, then in the settings, then deploy; the data volume keeps the old one otherwise. |
| Storage keys | Create the new key, deploy, then delete the old key. Short-lived download links are unaffected. |
| SMTP credentials | Create, deploy both environments, revoke the old one. |
| Deploy SSH key | New key pair, re-run the bootstrap with the new public key, update the settings. |

After a rotation: `/health/deep` returns 200 in both environments, one sign-in, one photo upload,
one password-reset email.

## One-off tasks

- **First admin**: `deploy/scripts/create-admin.mjs`, run inside the API image. It creates the
  platform admin (or resets its password and role) from environment variables; the password is
  never passed as an argument or printed.
- **Bucket CORS** for browser uploads: `deploy/scripts/bucket-cors.mjs`, same way.
- **Load check of the reserve race** (staging only, run inside the API image):
  `apps/e2e/load/reserve-race.mjs` fires concurrent reservations at an offer with a few bags and
  checks that exactly that many succeed, the rest get `RESERVATION_SOLD_OUT`, nothing returns a
  5xx, and the stored count ends at zero. It reports latency percentiles and removes its own
  rows.
