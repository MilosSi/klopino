#!/usr/bin/env bash
# deploy/server/restore.sh — restore ONE environment's Postgres from a backup
# made by backup.sh. Installed at /srv/klopino/restore.sh; run as `deploy`:
#
#   RESTORE_CONFIRM=staging /srv/klopino/restore.sh staging latest
#   RESTORE_CONFIRM=prod    /srv/klopino/restore.sh prod prod-2026-08-23T031500.dump
#   RESTORE_CONFIRM=staging /srv/klopino/restore.sh staging /srv/klopino/backups/staging/x.dump
#
# SOURCE = `latest` (newest object in s3://klopino-backups/<env>/), an object
# name in that prefix, or a local file path. RESTORE_CONFIRM must equal ENV —
# this DESTROYS the current database of that environment (it is replaced by
# the dump; nothing else on the server is touched).
#
# Steps: stop api → fetch dump (if remote) → drop + recreate DB `klopino` →
# pg_restore → `compose up -d api` (the one-shot `migrate` re-runs first, so a
# dump from an older release is migrated forward) → wait healthy → /health/deep.
set -euo pipefail

ENV="${1:?usage: restore.sh <staging|prod> <latest|object-name|local-path>}"
SOURCE="${2:?usage: restore.sh <staging|prod> <latest|object-name|local-path>}"
case "$ENV" in
  staging) API_HOST="api.staging.klopino.example" ;;
  prod) API_HOST="api.klopino.example" ;;
  *) echo "restore: unknown ENV '$ENV'" >&2; exit 2 ;;
esac
if [[ "${RESTORE_CONFIRM:-}" != "$ENV" ]]; then
  echo "restore: refusing — set RESTORE_CONFIRM=$ENV to overwrite the $ENV database" >&2
  exit 3
fi

ROOT="${KLOPINO_ROOT:-/srv/klopino}"
BUCKET="${BACKUP_BUCKET:-klopino-backups}"
DIR="$ROOT/$ENV"
CONTAINER="klopino-${ENV}-postgres-1"
log() { printf '[restore %s %s] %s\n' "$ENV" "$(date -Is)" "$*"; }
cd "$DIR"

# --- locate the dump -------------------------------------------------------
if [[ -f "$SOURCE" ]]; then
  file="$SOURCE"
else
  key_id=$(sed -n 's/^BACKUP_S3_ACCESS_KEY_ID=//p' backups.env)
  secret=$(sed -n 's/^BACKUP_S3_SECRET_ACCESS_KEY=//p' backups.env)
  export RCLONE_CONFIG=/dev/null RCLONE_CONFIG_BACKUPS_TYPE=s3 RCLONE_CONFIG_BACKUPS_PROVIDER=Other
  export RCLONE_CONFIG_BACKUPS_ENDPOINT="${BACKUP_S3_ENDPOINT:-https://<S3_ENDPOINT>}"
  export RCLONE_CONFIG_BACKUPS_REGION="${BACKUP_S3_REGION:-<S3_REGION>}"
  export RCLONE_CONFIG_BACKUPS_ACCESS_KEY_ID="$key_id" RCLONE_CONFIG_BACKUPS_SECRET_ACCESS_KEY="$secret"
  if [[ "$SOURCE" == latest ]]; then
    SOURCE=$(rclone lsf "backups:${BUCKET}/${ENV}/" | sort | tail -n1)
    [[ -n "$SOURCE" ]] || { log "no objects in s3://${BUCKET}/${ENV}/"; exit 4; }
  fi
  install -d -m 700 "$ROOT/backups/$ENV/restore"
  log "fetching s3://${BUCKET}/${ENV}/${SOURCE}"
  rclone copy "backups:${BUCKET}/${ENV}/${SOURCE}" "$ROOT/backups/$ENV/restore/"
  file="$ROOT/backups/$ENV/restore/$SOURCE"
  unset RCLONE_CONFIG_BACKUPS_ACCESS_KEY_ID RCLONE_CONFIG_BACKUPS_SECRET_ACCESS_KEY
fi
log "dump: $file ($(du -h "$file" | cut -f1))"
# Fail before touching anything if the file is not a pg_dump custom archive.
docker exec -i "$CONTAINER" pg_restore --list >/dev/null <"$file"

# --- swap the database ------------------------------------------------------
started=$(date +%s)
log "stopping api"
docker compose stop api >/dev/null
psql() { docker exec "$CONTAINER" psql -U klopino -d postgres -v ON_ERROR_STOP=1 -qAt -c "$1"; }
log "drop + create database klopino"
psql "DROP DATABASE IF EXISTS klopino WITH (FORCE)"
psql "CREATE DATABASE klopino OWNER klopino"
log "pg_restore"
docker exec -i "$CONTAINER" pg_restore -U klopino -d klopino --no-owner --no-privileges --exit-on-error <"$file"
tables=$(docker exec "$CONTAINER" psql -U klopino -d klopino -qAt -c "select count(*) from pg_tables where schemaname='public'")
log "restored $tables tables in $(($(date +%s) - started))s"

# --- bring the app back (migrate runs first via depends_on) -----------------
log "compose up -d api"
docker compose up -d api >/dev/null
for _ in $(seq 1 40); do
  if [[ $(docker inspect -f '{{.State.Health.Status}}' "klopino-${ENV}-api" 2>/dev/null) == healthy ]]; then break; fi
  sleep 3
done
code=$(curl -s -o /dev/null -w '%{http_code}' "https://${API_HOST}/health/deep" || true)
log "https://${API_HOST}/health/deep → $code"
[[ "$code" == 200 ]] || { log "FAILED health gate"; exit 5; }
log "done (total $(($(date +%s) - started))s)"
