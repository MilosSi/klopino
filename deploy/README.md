# deploy/ — everything the server needs

> This directory is the reference deployment the project used on a single
> server. The hosting has been shut down, and the GitHub deployment workflows
> are not part of the public repository, so read the workflow steps below as a
> description. For the wider picture see `docs/operations.md` and
> `docs/adr/0007-single-server-deployment.md`.

One VPS (`klopino-server`, <SERVER_HOST>) runs **staging and production**
side by side. **Nobody ever edits the server** — every change lands here, in
git, and reaches the server through GitHub Actions. If it is not in `deploy/`,
it does not exist. The server is disposable: `bootstrap.sh` + this
directory + the GitHub Environment secrets rebuild it from scratch.

## Layout

```
deploy/
  api/Dockerfile               API runtime image (build context = repo root)
  api/Dockerfile.dockerignore  context filter for that image (BuildKit per-Dockerfile ignore)
  app/compose.yml              ONE app stack template: postgres + migrate + api — instantiated
                               per environment with ENV=staging | ENV=prod
  app/compose.local-proof.yml  override for the local proof only (port publish, host gateway)
  env/staging.env              NON-secret env for staging (committed)
  env/prod.env                 NON-secret env for production (committed)
  edge/compose.yml             shared edge stack: Caddy (TLS, static, proxy) + Uptime Kuma
  edge/Caddyfile               the 7 public hosts + status.klopino.example
  server/bootstrap.sh          idempotent VPS bootstrap (docker, ufw, fail2ban, swap, deploy user) — see server/README.md
  scripts/remote-deploy.sh     runs ON the server per deploy: .env, pull, migrate, swap, health gate, rollback
  scripts/create-admin.mjs     one-shot (inside the api image): first platform ADMIN / superadmin password reset
  scripts/bucket-cors.mjs      one-shot (inside the api image): bucket CORS for browser uploads
```

Workflows: `.github/workflows/deploy.yml` (triggers: `staging` after green CI on
main, `production` on manual dispatch) → `.github/workflows/deploy-env.yml`
(the ONE reusable implementation, parameterised by `env: staging | prod`).

On the server:

```
/srv/klopino/
  edge/      deploy/edge/*                      → docker compose project `klopino-edge`
  staging/   deploy/app/compose.yml + .env      → project `klopino-staging` (container klopino-staging-api)
  prod/      deploy/app/compose.yml + .env      → project `klopino-prod`    (container klopino-prod-api)
  static/{staging,prod}/web                     apps/web bundle  (admin.*)  — rsynced by the workflow
  static/{staging,prod}/site                    apps/website bundle (klopino.example / staging.klopino.example)
```

All `api` containers and Caddy share the external Docker network `klopino-edge`
(`docker network create klopino-edge`, done by bootstrap). Each app stack has
its own private `internal` network for its Postgres; Caddy reaches the API by
the **pinned container name** `klopino-${ENV}-api` (set via `container_name`
in `app/compose.yml` so the Caddyfile target is deterministic, not dependent
on compose's `<project>-<service>-1` naming).

## How a release flows

```
push to main ──► CI (verify/db/e2e/secrets) green
                  └─► Deploy / staging   (automatic; needs repo variable DEPLOY_ENABLED=true)
Actions → Deploy → Run workflow (ref) ──► Deploy / production  (waits for a reviewer's approval
                                                                in Environment `production`)
```

Both jobs call `deploy-env.yml`, which for `<env>` ∈ {`staging`, `prod`}:

1. checks out the ref (staging: the exact sha CI just passed; production: the
   `ref` input — sha, tag or branch) and resolves it to a sha;
2. builds `deploy/api/Dockerfile` and pushes `ghcr.io/<OWNER>/<REPO>/api:<sha>` +
   the moving tag `:<env>-latest` (GHA layer cache; `GITHUB_TOKEN` login, no PAT);
3. `pnpm install --frozen-lockfile`, then `turbo run build --filter=web
   --filter=website` with `VITE_API_URL=https://api[.staging].klopino.example` and
   `VITE_SENTRY_DSN` baked in — once per environment;
4. writes the `deploy` SSH key from `DEPLOY_SSH_KEY` (mode 600) and a
   **pinned** `known_hosts` (the server's ed25519 key is hard-coded in the
   workflow — `ssh-keyscan -t ed25519 <SERVER_HOST>`; re-pin after a rebuild);
5. `rsync -az --delete` `apps/web/dist/` → `/srv/klopino/static/<env>/web/`
   and `apps/website/build/client/` → `…/site/` (Caddy serves them live — the
   static swap is instant and independent of the API swap);
6. `scp` `deploy/app/compose.yml`, `deploy/env/<env>.env`,
   `deploy/scripts/remote-deploy.sh` → `/srv/klopino/<env>/`;
7. runs `remote-deploy.sh` over SSH.

### How secrets cross SSH

`ENV` and `API_IMAGE` travel as env on the ssh command line (non-secret). Every
secret is written in the runner to a `mktemp` file (umask 077) as plain
`KEY=value` lines and **piped on stdin** of the ssh command; `remote-deploy.sh`
reads stdin into a map (value = everything after the first `=`, taken
literally — no shell evaluation, so spaces/quotes/`=` in values are fine).
Nothing secret is ever a process argument (not visible in `ps` on the
server), nothing is echoed, there is no `set -x` anywhere, and GitHub
additionally masks registered secret values in the log. Empty optional
secrets (`ADMIN_IP_ALLOWLIST`, `SENTRY_DSN`, …) are skipped with a warning.
Avoid `$` in secret values: compose applies `${…}` interpolation to `.env`
(the generators below produce hex — no `$`). The Postgres password is
percent-encoded by `remote-deploy.sh` when it composes `DATABASE_URL`
(`ab/cd+ef=gh` → `ab%2Fcd%2Bef%3Dgh`), so `/`, `+`, `=`, `@` in it are safe
either way.

### What `remote-deploy.sh` does on the server (as `deploy`, `set -euo pipefail`)

1. `docker login ghcr.io` with the run's `GITHUB_TOKEN` (valid for that run only).
2. Writes `/srv/klopino/<env>/.env` (mode 600) = `<env>.env` template +
   `ENV`, `API_IMAGE`, `DATABASE_URL=postgres://klopino:${POSTGRES_PASSWORD}@postgres:5432/klopino`
   + every non-empty app secret. `.env` is both compose's interpolation file
   and the `env_file` of `migrate`/`api`, so a plain `docker compose ps|logs`
   in that directory works without arguments. Writes `backups.env` (mode 600)
   with `BACKUP_S3_ACCESS_KEY_ID`/`BACKUP_S3_SECRET_ACCESS_KEY` for
   `backup.sh` (not read by the app).
3. Remembers `CURRENT_TAG` (if any) as the rollback target.
4. `docker compose pull` + `docker compose up -d --remove-orphans`: the
   one-shot `migrate` service runs first; `api` is recreated only after it
   exited 0 (a failed migration = failed deploy, old `api` keeps running).
5. Gate: waits up to 90 s for the `klopino-<env>-api` container to be
   `healthy`, then `curl -fsS https://api[.staging].klopino.example/health/deep`
   (3 tries) **through Caddy** — proves TLS + proxy + db + storage + crons.
6. Failure → prints the last 50 api (or migrate) log lines, `compose up -d`
   with the previous tag, waits healthy, `exit 1` (the job goes red).
   Success → writes `CURRENT_TAG`, `docker image prune -f` (dangling only —
   previous tags stay pullable from GHCR anyway), one-line summary.

Migrations are forward-only: a rollback restores the previous **image**, not
the schema — write migrations that the previous release tolerates (additive
first, destructive in a later release).

## Rollback

- **Production:** Actions → Deploy → Run workflow → `ref` = the previous good
  sha (find it in the last green Deploy run's summary or `CURRENT_TAG` on the
  server) → approve. Same path as a release, same gate.
- **Staging:** has no manual trigger — re-run the last green *Deploy /
  staging* run (Actions → the run → "Re-run all jobs") or push a revert to
  `main`.
- Automatic: a deploy whose health gate fails rolls itself back to the
  previous tag before the job fails (see above).
- A rollback restores the previous **image only** — migrations already
  applied stay (forward-only). Expand/contract discipline: ship additive
  schema changes first, drop/rename columns in a later release the previous
  image no longer runs against.

## Secrets — GitHub Environments `staging` and `production`

`deploy/env/<env>.env` holds every NON-secret value (committed, reviewable).
Everything below is a **GitHub Environment secret**, entered in BOTH
environments (`staging` and `production`) unless noted — never written into
this repo:

| Secret                                                    | Used by                           | Notes                                                                 |
| --------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------------- |
| `DEPLOY_SSH_KEY`                                          | workflow (ssh/rsync/scp)          | private half of the `deploy` user's key (`~/.ssh/klopino-deploy`) — same value in both envs |
| `POSTGRES_PASSWORD`                                       | compose (`postgres`) + `DATABASE_URL` | `openssl rand -hex 32` — **different per env**; changing it after the first boot does NOT change the running DB's password (pgdata keeps the original) |
| `JWT_ACCESS_SECRET`                                       | api                               | `openssl rand -hex 32` (64 chars ≥ 32) — different per env            |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`                | api                               | S3-compatible object storage key for the `klopino-<env>` bucket             |
| `SMTP_PASS`                                               | api                               | SMTP provider API key (`SMTP_USER=apikey` is in the env file)                |
| `SENTRY_DSN`                                              | api                               | API Sentry project (optional on staging)                              |
| `VITE_SENTRY_DSN`                                         | web build (build-time)            | web Sentry project (optional on staging)                              |
| `INVOICE_ISSUER_NAME`, `INVOICE_ISSUER_ADDRESS`, `INVOICE_ISSUER_REG_NUMBER`, `INVOICE_ISSUER_PIB`, `INVOICE_ISSUER_BANK`, `INVOICE_ISSUER_ACCOUNT` | api | legal data on invoice PDFs — production refuses to boot without all six; staging may use placeholders (`Klopino DOO (STAGING)`) |
| `ADMIN_IP_ALLOWLIST`                                      | api                               | optional CSV; leave unset = off                                       |
| `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`  | `backup.sh` via `backups.env` | key for the `klopino-backups` bucket — same pair in both envs         |
| `BACKUP_HEARTBEAT_URL` (optional)                          | `backup.sh` via `backups.env` | Uptime Kuma push-monitor URL, pinged after a successful backup — same value in both envs |

Repository **variable** (not secret): `DEPLOY_ENABLED=true` enables the
automatic staging job. Until it exists, `Deploy / staging` is skipped (no
noisy red runs before the secrets are in place). The deploy workflow also reads
`SERVER_HOST`, `SERVER_HOST_KEY` (the pinned `ssh-keyscan -t ed25519` line) and
`IMAGE_REPO` (lowercase `ghcr.io/<owner>/<repo>/api`) from repository variables.

`PUSH_PROVIDER=expo` needs **no extra secret** — the Expo push API
(`https://exp.host/--/api/v2/push/send`) is called unauthenticated (see
`apps/api/src/push/providers/expo-push.provider.ts`). Staging uses `mock`.

### First-time setup

1. GitHub → repo **Settings → Environments → New environment**: create
   `staging`, then `production`.
2. On `production`: **Deployment protection rules → Required reviewers** →
   add yourself → Save. (Optionally also "Deployment branches and tags":
   allow `main` + tags.)
3. Generate the random secrets once per environment (keep them only in GitHub):
   ```sh
   openssl rand -hex 32      # → POSTGRES_PASSWORD (staging)
   openssl rand -hex 32      # → POSTGRES_PASSWORD (production)
   openssl rand -hex 32      # → JWT_ACCESS_SECRET (staging)
   openssl rand -hex 32      # → JWT_ACCESS_SECRET (production)
   cat ~/.ssh/klopino-deploy # → DEPLOY_SSH_KEY (whole file incl. BEGIN/END lines, both envs)
   ```
4. In **each** environment → **Environment secrets → Add secret**, paste
   every row of the table above (`SENTRY_DSN`, `VITE_SENTRY_DSN`,
   `ADMIN_IP_ALLOWLIST` may be skipped on staging). Production needs the REAL
   `INVOICE_ISSUER_*` company data.
5. **Settings → Secrets and variables → Actions → Variables** → New
   repository variable `DEPLOY_ENABLED` = `true`.
6. Trigger staging: push any commit to `main` (or re-run the latest CI run);
   watch Actions → Deploy → `staging`. Expect
   `https://api.staging.klopino.example/health/deep` → 200.
7. Production: Actions → Deploy → **Run workflow** → `ref` = the sha
   staging is running → approve the pending `production` job.

## The API image

- **Debian `node:24-bookworm-slim`, not alpine** — `argon2` ships glibc
  prebuilds; on musl it would compile from source.
- **`pnpm deploy --prod --legacy /out`** produces the runtime tree. The repo
  uses pnpm's **hoisted linker** (Expo/Metro in `apps/mobile` need a flat
  `node_modules`), and under hoisting the root `node_modules` carries EVERY
  workspace importer's dependencies even with `--filter api...` (expo,
  react-native, … ≈ 1.2 GB). `pnpm deploy` instead
  materialises a self-contained directory: `apps/api` + prod-only
  `node_modules` (≈ 230 MB) with `@so/domain|db|contracts` copied in as real
  directories under `node_modules/@so/*`. The runtime stage copies `/out` to
  `/app`; **no pnpm in the runtime image** (nothing to download at
  container start).
- Entry point: `node dist/src/main.js` — `nest build` emits under `dist/src/`
  because `tsconfig` `rootDir` covers more than `src` (`apps/api`
  `start:prod` points there too).
- **Migrations run from the same image** — the `migrate` service in
  `app/compose.yml` runs
  `cd node_modules/@so/db && /app/node_modules/.bin/drizzle-kit migrate`.
  drizzle-kit is therefore a runtime **`dependency`** of `@so/db`, not a
  devDependency — it is the only migrator we have (no programmatic runner) and
  `pnpm deploy --prod` would otherwise leave it out. It needs
  `drizzle.config.ts`, `migrations/**` (incl. `meta/`) and the TS schema
  `src/schema/**` (the config's `schema:` points there), all relative to cwd —
  hence the `cd`; `pnpm deploy` copies the whole package dir, the Dockerfile
  then prunes everything under `src/` except `schema/`. drizzle-kit bundles
  its own esbuild loader, so **no `tsx`/`ts-node`** is needed for the TS
  config/schema.
- Build stage: `corepack` pins pnpm from root `packageManager`; `CI=true`
  keeps pnpm non-interactive; the pnpm store is a BuildKit cache mount so
  rebuilds do not re-download (expect ≈ 5 min on a cold cache, seconds warm).
- Runs as `node` under `tini`; `EXPOSE 3000`; health = `GET /` (liveness),
  `GET /health/deep` (db + storage + cron staleness, 200/503).

Production boot refuses (see `apps/api/src/config/env.ts`): the dev
`DATABASE_URL`, a missing `JWT_ACCESS_SECRET`, `RATE_LIMIT_DISABLED=true`,
`STORAGE_PROVIDER=mock`, `EMAIL_PROVIDER=mock`, `minioadmin` S3 creds,
missing `SMTP_USER`/`SMTP_PASS`, any missing `INVOICE_ISSUER_*`.
`TRUST_PROXY=1` is mandatory behind Caddy (one hop) or the rate limiter and
admin IP allowlist would see Caddy's IP.

## One-shot ops scripts

`deploy/scripts/*.mjs` are plain Node ESM scripts **baked into the API image**
at `/app/deploy/` (Dockerfile `COPY deploy/scripts/*.mjs`), so they reuse the
image's own `@so/db`, `drizzle-orm`, `argon2` and `@aws-sdk/client-s3` — no
tooling on the server, nothing to install. They run from the stack directory
via `docker compose run --rm --no-deps api node /app/deploy/<script>.mjs`,
which inherits the stack's `.env` (`DATABASE_URL`, `S3_*`, `CORS_ORIGINS`).
Both are idempotent. Operational procedures are described in
`docs/operations.md`.

### First admin

CLAUDE.md: "the first admin is seeded; every other admin is minted by an
admin". The dev seed (`pnpm --filter @so/db db:seed`) is dev-only, so on a
fresh staging/prod DB the seed path is `create-admin.mjs`:

```sh
ssh deploy@<SERVER_HOST>
cd /srv/klopino/staging      # or prod
ADMIN_EMAIL=someone@klopino.example ADMIN_PASSWORD="$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9')" \
  docker compose run --rm --no-deps -e ADMIN_EMAIL -e ADMIN_PASSWORD api node /app/deploy/create-admin.mjs
# → "admin created: someone@klopino.example"   (first run)
# → "admin ensured: someone@klopino.example"   (again: password replaced, role forced to ADMIN)
```

Inserts a `users` row with `role='ADMIN'`, `chain_id=NULL` (the only chainless
shape the `users_admin_no_chain` CHECK accepts), `password_set_at=now()`,
argon2id hash with the same options as `PasswordService.hash()`. The password
is taken from env only (never an argument, never printed); keep it in a
password manager — the same command resets it. Minimum 12 characters.

### Bucket CORS

Browser uploads POST presigned forms straight to the bucket from the admin
panel origin, so each bucket must allow that origin:

```sh
cd /srv/klopino/staging      # or prod
docker compose run --rm --no-deps api node /app/deploy/bucket-cors.mjs
# prints the rule read back via GetBucketCors
```

Applies ONE rule: `AllowedOrigins` = every entry of `CORS_ORIGINS`,
`AllowedMethods` GET/HEAD/POST/PUT, `AllowedHeaders *`, `ExposeHeaders ETag`,
`MaxAgeSeconds 3600`. Verify from anywhere:

```sh
curl -sI -X OPTIONS "https://<S3_ENDPOINT>/klopino-staging/" \
  -H "Origin: https://admin.staging.klopino.example" -H "Access-Control-Request-Method: POST" \
  | grep -i access-control
```

Local MinIO answers `PutBucketCors` with 501 NotImplemented (it allows every
origin by default) — the local proof only covers the script loading; the real
proof is the provider preflight above.

## Caddy (deploy/edge/Caddyfile)

| Host                        | Serves                                            |
| --------------------------- | ------------------------------------------------- |
| `klopino.example`               | static site `/srv/static/prod/site` (clean URLs)  |
| `www.klopino.example`           | 301 → `https://klopino.example{uri}`                  |
| `admin.klopino.example`         | SPA `/srv/static/prod/web` (`try_files … /index.html`) |
| `api.klopino.example`           | `reverse_proxy klopino-prod-api:3000`             |
| `staging.klopino.example`       | static site `/srv/static/staging/site`            |
| `admin.staging.klopino.example` | SPA `/srv/static/staging/web`                     |
| `api.staging.klopino.example`   | `reverse_proxy klopino-staging-api:3000`          |
| `status.klopino.example`        | `reverse_proxy uptime-kuma:3001`  |

Static-site snippet: `try_files {path} {path}/index.html {path}.html
/__spa-fallback.html` (react-router prerender layout) and `*.data` →
`Content-Type: text/x-script.turbo-stream`. Static hosts get HSTS / nosniff /
`X-Frame-Options: DENY` / Referrer-Policy headers; the API sets its own via
helmet. TLS: automatic (Let's Encrypt, ACME email `ops@klopino.example`), certs in
the `caddy_data` volume.

Validate after every edit:

```sh
docker run --rm -v "$PWD/deploy/edge/Caddyfile:/etc/caddy/Caddyfile" caddy:2 \
  caddy validate --config /etc/caddy/Caddyfile
```

## Local proof (rerun after touching the Dockerfile/compose)

Needs Docker Desktop and the dev `docker-compose.yml` stack running (for
Mailpit and MinIO). Uses a THROWAWAY Postgres inside the stack — never the dev
DB. Production boot refuses `minioadmin`, so create a second MinIO user first.

```sh
# 1. image
docker build -f deploy/api/Dockerfile -t klopino-api:local .

# 2. a non-root MinIO user + bucket for the storage probe
docker run --rm --network klopino_default --entrypoint /bin/sh minio/mc:latest -c \
  "mc alias set local http://minio:9000 minioadmin minioadmin >/dev/null && \
   mc admin user add local localtest localtestsecret && \
   mc admin policy attach local readwrite --user localtest && \
   mc mb --ignore-existing local/klopino-local"

# 3. throwaway deploy/app/.env (gitignored) — NODE_ENV=production + everything
#    productionSecretIssues demands, with dummy values:
#    DATABASE_URL=postgres://klopino:localpw@postgres:5432/klopino
#    JWT_ACCESS_SECRET=<32+ chars>  TRUST_PROXY=1
#    STORAGE_PROVIDER=s3 S3_ENDPOINT=http://host.docker.internal:9000
#    S3_ACCESS_KEY_ID=localtest S3_SECRET_ACCESS_KEY=localtestsecret S3_BUCKET=klopino-local
#    EMAIL_PROVIDER=smtp SMTP_HOST=host.docker.internal SMTP_PORT=1025 SMTP_USER=x SMTP_PASS=x
#    PUSH_PROVIDER=mock  INVOICE_ISSUER_{NAME,ADDRESS,REG_NUMBER,PIB,BANK,ACCOUNT}=<dummy>

# 4. stack (publish the port only for the proof)
docker network create klopino-edge   # once
cd deploy/app
ENV=local API_IMAGE=klopino-api:local POSTGRES_PASSWORD=localpw \
  docker compose -f compose.yml -f compose.local-proof.yml up -d
docker logs klopino-local-migrate-1                 # drizzle-kit migrate, exit 0
docker exec klopino-local-postgres-1 psql -U klopino -d klopino -tAc \
  'select count(*) from drizzle.__drizzle_migrations'   # = number of migrations/*.sql
curl -s localhost:3100/                             # 200
curl -s localhost:3100/health/deep | jq             # 200, db:true, storage:true

# 5. tear down
ENV=local API_IMAGE=klopino-api:local POSTGRES_PASSWORD=localpw \
  docker compose -f compose.yml -f compose.local-proof.yml down -v
docker run --rm --network klopino_default --entrypoint /bin/sh minio/mc:latest -c \
  "mc alias set local http://minio:9000 minioadmin minioadmin >/dev/null && \
   mc admin user remove local localtest && mc rb --force local/klopino-local"
```

`compose.local-proof.yml` (committed, local only) adds `ports: ['3100:3000']`
and `extra_hosts: ['host.docker.internal:host-gateway']` to `api`/`migrate`;
on the server nothing is published — Caddy is the only entry point.

A healthy run shows `migrate` exiting 0 with one row in
`drizzle.__drizzle_migrations` per migration file; `api` healthy; `GET /` → 200;
`GET /health/deep` → 200 `{"status":"ok","db":true,"storage":true,"crons":[…]}`.
