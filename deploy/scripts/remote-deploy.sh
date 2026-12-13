#!/usr/bin/env bash
# deploy/scripts/remote-deploy.sh — runs ON the server as `deploy`, invoked by
# .github/workflows/deploy-env.yml over SSH:
#
#   ssh deploy@host "ENV=staging API_IMAGE=ghcr.io/…:<sha> bash /srv/klopino/staging/remote-deploy.sh" < secrets.env
#
# Non-secret parameters come as env on the command line (ENV, API_IMAGE).
# EVERY secret arrives on STDIN as plain `KEY=value` lines (one per line, the
# value is everything after the first `=`, taken literally — no shell
# evaluation, no quoting rules). Nothing secret is ever a process argument
# (visible in `ps`) and nothing is echoed; `set -x` is deliberately absent.
#
# What it does, in order:
#   1. docker login ghcr.io with the run's GITHUB_TOKEN (no PAT on the server)
#   2. .env (mode 600) = deploy/env/${ENV}.env template + ENV/API_IMAGE +
#      DATABASE_URL (password percent-encoded) + every non-empty app secret
#      backups.env (mode 600) = BACKUP_S3_* pair (consumed by backup.sh)
#   3. remember the running tag (CURRENT_TAG → PREVIOUS_TAG)
#   4. compose pull + up -d (the one-shot `migrate` service runs first; `api`
#      is replaced only after it exited 0)
#   5. wait for the api container to report healthy, then curl the PUBLIC
#      https://api[.staging].klopino.example/health/deep through Caddy
#   6. failure → roll back to PREVIOUS_TAG (if any) and exit 1
#      success → write CURRENT_TAG, prune dangling images, one-line summary
set -euo pipefail

: "${ENV:?ENV is required (staging|prod)}"
: "${API_IMAGE:?API_IMAGE is required}"

case "$ENV" in
  staging) API_HOST="api.staging.klopino.example" ;;
  prod) API_HOST="api.klopino.example" ;;
  *)
    echo "remote-deploy: unknown ENV '$ENV' (expected staging|prod)" >&2
    exit 2
    ;;
esac

DIR="${KLOPINO_ROOT:-/srv/klopino}/${ENV}"   # override only for local dry runs
cd "$DIR"

log() { printf '[remote-deploy %s] %s\n' "$ENV" "$*"; }

# RFC 3986 percent-encoding of a userinfo component (pure bash, byte-wise —
# no jq/python dependency on the server). A base64 password carries `/`,
# `+`, `=` which would make the api's URL parser reject DATABASE_URL.
urlencode() {
  local LC_ALL=C s="$1" out="" i c   # LC_ALL=C → iterate bytes, not code points
  for ((i = 0; i < ${#s}; i++)); do
    c="${s:i:1}"
    case "$c" in
      [A-Za-z0-9._~-]) out+="$c" ;;
      *) printf -v out '%s%%%02X' "$out" "'$c" ;;
    esac
  done
  printf '%s' "$out"
}

# Run-scoped token hygiene: never leave the GITHUB_TOKEN in ~/.docker/config.json.
trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT

# ---------------------------------------------------------------- 0. secrets
# Keys handled by this script itself (never written to .env):
CONTROL_KEYS=" GITHUB_ACTOR GITHUB_TOKEN BACKUP_S3_ACCESS_KEY_ID BACKUP_S3_SECRET_ACCESS_KEY BACKUP_HEARTBEAT_URL "

declare -A SECRET
if [[ -t 0 ]]; then
  echo "remote-deploy: secrets must be piped on stdin (KEY=value lines)" >&2
  exit 2
fi
lineno=0
while IFS= read -r line || [[ -n "$line" ]]; do
  lineno=$((lineno + 1))
  [[ -z "$line" || "$line" == \#* ]] && continue
  key="${line%%=*}"
  value="${line#*=}"
  # Values pasted into GitHub secrets may carry stray leading/trailing
  # whitespace or a CR; no secret of ours legitimately starts/ends with one.
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  if [[ ! "$key" =~ ^[A-Z][A-Z0-9_]*$ ]]; then
    # never print the fragment — it may be part of a multi-line secret value
    echo "remote-deploy: refusing malformed secret line ${lineno} on stdin" >&2
    exit 2
  fi
  SECRET["$key"]="$value"
done

: "${SECRET[GITHUB_ACTOR]:?GITHUB_ACTOR missing on stdin}"
: "${SECRET[GITHUB_TOKEN]:?GITHUB_TOKEN missing on stdin}"
: "${SECRET[POSTGRES_PASSWORD]:?POSTGRES_PASSWORD missing on stdin}"

# ------------------------------------------------------------ 1. registry
log "docker login ghcr.io as ${SECRET[GITHUB_ACTOR]}"
docker login ghcr.io -u "${SECRET[GITHUB_ACTOR]}" --password-stdin <<<"${SECRET[GITHUB_TOKEN]}" >/dev/null

# ------------------------------------------------------------ 2. env files
# .env is BOTH compose's interpolation file (${ENV}, ${API_IMAGE},
# ${POSTGRES_PASSWORD} in compose.yml) and the api/migrate env_file — so a
# plain `docker compose ps|logs` in this directory works without arguments.
umask 077
{
  cat "${ENV}.env"
  printf '\n# --- written by remote-deploy.sh (do not edit; redeploy instead) ---\n'
  printf 'ENV=%s\n' "$ENV"
  printf 'API_IMAGE=%s\n' "$API_IMAGE"
  printf 'DATABASE_URL=postgres://klopino:%s@postgres:5432/klopino\n' "$(urlencode "${SECRET[POSTGRES_PASSWORD]}")"
  for key in $(printf '%s\n' "${!SECRET[@]}" | sort); do
    [[ "$CONTROL_KEYS" == *" $key "* ]] && continue
    [[ -z "${SECRET[$key]}" ]] && continue
    printf '%s=%s\n' "$key" "${SECRET[$key]}"
  done
} >.env.tmp
mv -f .env.tmp .env

{
  printf 'BACKUP_S3_ACCESS_KEY_ID=%s\n' "${SECRET[BACKUP_S3_ACCESS_KEY_ID]:-}"
  printf 'BACKUP_S3_SECRET_ACCESS_KEY=%s\n' "${SECRET[BACKUP_S3_SECRET_ACCESS_KEY]:-}"
  printf 'BACKUP_HEARTBEAT_URL=%s\n' "${SECRET[BACKUP_HEARTBEAT_URL]:-}"
} >backups.env.tmp
mv -f backups.env.tmp backups.env
umask 022
log ".env (${#SECRET[@]} secret keys received) and backups.env written"

# ------------------------------------------------------------ 3. tags
PREVIOUS_TAG=""
if [[ -f CURRENT_TAG ]]; then
  PREVIOUS_TAG="$(<CURRENT_TAG)"
fi
if [[ "$PREVIOUS_TAG" == "$API_IMAGE" ]]; then
  log "redeploying the already-current image ${API_IMAGE}"
fi

compose() {
  ENV="$ENV" API_IMAGE="$1" POSTGRES_PASSWORD="${SECRET[POSTGRES_PASSWORD]}" \
    docker compose -f compose.yml "${@:2}"
}

API_CONTAINER="klopino-${ENV}-api"

wait_healthy() {
  # up to ~90 s (start_period 20 s + interval 15 s × retries 5 in compose.yml)
  local i status
  for i in $(seq 1 30); do
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$API_CONTAINER" 2>/dev/null || echo missing)"
    case "$status" in
      healthy) return 0 ;;
      unhealthy | exited | dead | missing)
        log "api container is '${status}' after $((i * 3)) s"
        return 1
        ;;
    esac
    sleep 3
  done
  log "api container not healthy after 90 s (last: ${status})"
  return 1
}

deep_health() {
  local url="https://${API_HOST}/health/deep" i
  for i in 1 2 3; do
    if curl -fsS --max-time 10 "$url" >/dev/null; then
      return 0
    fi
    sleep 5
  done
  log "GET ${url} failed 3×"
  return 1
}

rollback() {
  if [[ -z "$PREVIOUS_TAG" || "$PREVIOUS_TAG" == "$API_IMAGE" ]]; then
    log "no previous tag to roll back to — leaving the stack as is"
    docker logs --tail 50 "$API_CONTAINER" 2>&1 | sed 's/^/  api| /' || true
    return
  fi
  log "ROLLBACK → ${PREVIOUS_TAG}"
  docker logs --tail 50 "$API_CONTAINER" 2>&1 | sed 's/^/  api| /' || true
  # .env must agree with what is running, so a later manual `compose up` is safe
  sed -i "s|^API_IMAGE=.*|API_IMAGE=${PREVIOUS_TAG}|" .env
  if compose "$PREVIOUS_TAG" up -d --remove-orphans && wait_healthy; then
    log "rollback healthy (${PREVIOUS_TAG})"
  else
    log "rollback FAILED — manual intervention required"
  fi
}

# ------------------------------------------------------------ 4. release
log "pull ${API_IMAGE}"
compose "$API_IMAGE" pull --quiet

log "up -d (migrate → api)"
if ! compose "$API_IMAGE" up -d --remove-orphans; then
  log "compose up failed (migration or container start)"
  docker logs --tail 50 "$(docker ps -aq --filter "name=klopino-${ENV}-migrate" | head -n1)" 2>&1 | sed 's/^/  migrate| /' || true
  rollback
  exit 1
fi

# ------------------------------------------------------------ 5. gate
if ! wait_healthy || ! deep_health; then
  rollback
  exit 1
fi

# ------------------------------------------------------------ 6. done
# PREVIOUS_TAG = the rollback target for the runbook (`gh workflow run … -f ref=`).
if [[ -n "$PREVIOUS_TAG" && "$PREVIOUS_TAG" != "$API_IMAGE" ]]; then
  printf '%s\n' "$PREVIOUS_TAG" >PREVIOUS_TAG
fi
printf '%s\n' "$API_IMAGE" >CURRENT_TAG
docker image prune -f >/dev/null || true
log "OK ${API_IMAGE} live at https://${API_HOST} (previous: ${PREVIOUS_TAG:-none})"
