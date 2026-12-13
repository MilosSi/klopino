# deploy/api/Dockerfile — API runtime image. Build context = REPO ROOT:
#   docker build -f deploy/api/Dockerfile -t klopino-api:local .
#
# Debian (not alpine): argon2 ships glibc prebuilds; musl would compile from
# source (needs python/make/g++ in the image).
#
# Two stages. `build` installs the workspace, compiles TS, then runs
# `pnpm deploy --prod` which materialises a SELF-CONTAINED /out: the api
# package + prod-only node_modules, with the @so/* workspace packages copied
# in as real directories (not symlinks). Why not copy the monorepo tree: with
# `node-linker: hoisted` the root node_modules carries EVERY importer's deps
# (expo, react-native … ≈1.2 GB) regardless of --filter; deploy gives ≈230 MB
# and needs neither pnpm nor corepack at runtime. `runtime` copies /out to
# /app and runs as `node`. Both commands work inside the image:
#   node dist/src/main.js                           (nest build rootDir quirk)
#   sh -c 'cd node_modules/@so/db && /app/node_modules/.bin/drizzle-kit migrate'
#     (drizzle.config.ts, migrations/ and src/schema/ are shipped by deploy —
#      see deploy/README.md; used by deploy/app/compose.yml `migrate`)

FROM node:24-bookworm-slim AS build
RUN corepack enable
# CI=true keeps pnpm non-interactive (no TTY prompts inside docker build).
ENV CI=true
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages ./packages
COPY apps/api ./apps/api
# `api...` = api + its workspace deps (@so/domain, @so/db, @so/contracts, @so/config).
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
  pnpm install --frozen-lockfile --filter api...
RUN pnpm --filter api... run build
# --legacy: copy workspace packages in (no inject-workspace-packages needed).
# deploy copies whole package dirs (no `files` fields) — drop sources/tests the
# runtime never reads; @so/db keeps src/schema for drizzle-kit.
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
  pnpm --filter api deploy --prod --legacy /out \
  && rm -rf /out/src /out/test /out/node_modules/@so/domain/src /out/node_modules/@so/contracts/src \
  && find /out/node_modules/@so/db/src -mindepth 1 -maxdepth 1 ! -name schema -exec rm -rf {} +

FROM node:24-bookworm-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends tini ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
# One-shot ops scripts (first admin, bucket CORS) run via
# `docker compose run --rm --no-deps api node /app/deploy/<script>.mjs` and
# reuse this image's node_modules — see deploy/README.md "First admin".
COPY --chown=node:node deploy/scripts/*.mjs ./deploy/
USER node
EXPOSE 3000
ENTRYPOINT ["tini", "--"]
CMD ["node", "dist/src/main.js"]
