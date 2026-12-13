#!/usr/bin/env bash
# deploy/server/backup.sh — nightly logical backup of every app stack's
# Postgres to S3-compatible object storage (bucket `klopino-backups`, prefix <env>/).
#
# Installed at /srv/klopino/backup.sh by the deploy workflow (every env deploy
# ships the same file) and scheduled by /etc/cron.d/klopino-backup (written by
# deploy/server/bootstrap.sh) as the `deploy` user at 03:15 Europe/Belgrade.
# Manual run: `ssh deploy@<SERVER_HOST> /srv/klopino/backup.sh [staging|prod]`.
#
# Per environment (prod first, then staging):
#   1. skip (not fail) when the stack is not deployed yet — no backups.env
#      (written by remote-deploy.sh from the BACKUP_S3_* GitHub secrets) or
#      no running postgres container;
#   2. `pg_dump -Fc` (custom format — already compressed, restorable with
#      pg_restore, table-selective) into /srv/klopino/backups/<env>/;
#   3. `rclone copy` to :s3:klopino-backups/<env>/, then prune objects older
#      than RETENTION_DAYS (14) remotely and keep the last LOCAL_KEEP (2) dumps
#      locally for a fast restore;
#   4. touch /srv/klopino/backup-last-ok (heartbeat: its mtime is the last
#      fully successful run — check it in the runbook / Kuma).
# Any failure in any env → non-zero exit, the heartbeat is NOT touched, and
# cron mails/logs the error (see /srv/klopino/backup.log).
set -euo pipefail

ROOT="${KLOPINO_ROOT:-/srv/klopino}"
BUCKET="${BACKUP_BUCKET:-klopino-backups}"
S3_ENDPOINT="${BACKUP_S3_ENDPOINT:-https://<S3_ENDPOINT>}"
S3_REGION="${BACKUP_S3_REGION:-<S3_REGION>}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
LOCAL_KEEP="${LOCAL_KEEP:-2}"
ENVS=("$@")
if [[ ${#ENVS[@]} -eq 0 ]]; then ENVS=(prod staging); fi

log() { printf '[backup %s] %s\n' "$(date -Is)" "$*"; }

# rclone remote `backups` configured purely from env (no rclone.conf on disk;
# the key pair lives only in <env>/backups.env, mode 600).
export RCLONE_CONFIG=/dev/null   # no rclone.conf lookup (silences the NOTICE)
export RCLONE_CONFIG_BACKUPS_TYPE=s3
export RCLONE_CONFIG_BACKUPS_PROVIDER=Other
export RCLONE_CONFIG_BACKUPS_ENDPOINT="$S3_ENDPOINT"
export RCLONE_CONFIG_BACKUPS_REGION="$S3_REGION"
export RCLONE_CONFIG_BACKUPS_ACL=private

failed=0
done_any=0
for ENV in "${ENVS[@]}"; do
  dir="$ROOT/$ENV"
  container="klopino-${ENV}-postgres-1"
  if [[ ! -f "$dir/backups.env" ]]; then
    log "$ENV: no $dir/backups.env — stack not deployed yet, skipping"
    continue
  fi
  if ! docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null | grep -qx true; then
    log "$ENV: container $container not running, skipping"
    continue
  fi

  # backups.env = KEY=value lines (written by remote-deploy.sh, no quoting).
  key_id=$(sed -n 's/^BACKUP_S3_ACCESS_KEY_ID=//p' "$dir/backups.env")
  secret=$(sed -n 's/^BACKUP_S3_SECRET_ACCESS_KEY=//p' "$dir/backups.env")
  if [[ -z "$key_id" || -z "$secret" ]]; then
    log "$ENV: BACKUP_S3_* missing in backups.env — add the GitHub secrets and redeploy"
    failed=1
    continue
  fi
  export RCLONE_CONFIG_BACKUPS_ACCESS_KEY_ID="$key_id"
  export RCLONE_CONFIG_BACKUPS_SECRET_ACCESS_KEY="$secret"

  local_dir="$ROOT/backups/$ENV"
  install -d -m 700 "$local_dir"
  stamp=$(date +%Y-%m-%dT%H%M%S)
  file="$local_dir/${ENV}-${stamp}.dump"
  started=$(date +%s)

  if ! docker exec "$container" pg_dump -U klopino -Fc --no-owner klopino >"$file.tmp"; then
    log "$ENV: pg_dump FAILED"
    rm -f "$file.tmp"
    failed=1
    continue
  fi
  mv -f "$file.tmp" "$file"
  size=$(du -h "$file" | cut -f1)

  if ! rclone copy --s3-no-check-bucket "$file" "backups:${BUCKET}/${ENV}/"; then
    log "$ENV: rclone copy FAILED (dump kept locally at $file)"
    failed=1
    continue
  fi
  # Remote retention — only our own prefix, only older than the window.
  rclone delete --min-age "${RETENTION_DAYS}d" "backups:${BUCKET}/${ENV}/" || log "$ENV: remote prune warning (non-fatal)"
  # Local retention — newest LOCAL_KEEP dumps stay for a fast restore.
  ls -1t "$local_dir"/*.dump 2>/dev/null | tail -n +"$((LOCAL_KEEP + 1))" | xargs -r rm -f

  log "$ENV: ok $(basename "$file") ($size, $(($(date +%s) - started))s) → s3://${BUCKET}/${ENV}/"
  done_any=1
done

unset RCLONE_CONFIG_BACKUPS_ACCESS_KEY_ID RCLONE_CONFIG_BACKUPS_SECRET_ACCESS_KEY

if [[ $failed -ne 0 ]]; then
  log "FAILED — heartbeat not updated"
  exit 1
fi
if [[ $done_any -eq 1 ]]; then
  touch "$ROOT/backup-last-ok"
  # Uptime Kuma push monitor ("Backup", 25 h window): pinged ONLY after a fully
  # successful run — a missed ping raises an alert. URL = BACKUP_HEARTBEAT_URL
  # GitHub secret → backups.env (any env's copy works, the run is server-wide).
  heartbeat_url=""
  for ENV in "${ENVS[@]}"; do
    if [[ -f "$ROOT/$ENV/backups.env" ]]; then
      heartbeat_url=$(sed -n 's/^BACKUP_HEARTBEAT_URL=//p' "$ROOT/$ENV/backups.env" | head -n1)
      [[ -n "$heartbeat_url" ]] && break
    fi
  done
  if [[ -n "$heartbeat_url" ]]; then
    if curl -fsS --max-time 20 "$heartbeat_url" >/dev/null; then
      log "heartbeat pinged"
    else
      log "heartbeat ping FAILED (backup itself is fine)"
    fi
  fi
fi
log "done"
