#!/usr/bin/env bash
# deploy/server/bootstrap.sh — one-shot, IDEMPOTENT server bootstrap for the
# klopino VPS (Ubuntu 26.04). Run as root:
#
#   scp deploy/server/bootstrap.sh root@<SERVER_HOST>:/root/
#   ssh root@<SERVER_HOST> "DEPLOY_PUBKEY='$(cat ~/.ssh/klopino-deploy.pub)' bash /root/bootstrap.sh"
#
# Every change to the server MUST be expressed here (the server is disposable:
# bootstrap + deploy/ + GitHub secrets rebuild it from scratch). Safe to re-run:
# every step checks its own precondition and is a no-op when already applied.
#
# Lockout safety: root keeps key login (PermitRootLogin prohibit-password), the
# `deploy` user inherits root's authorized_keys, ufw allows 22 BEFORE enabling,
# sshd is validated (`sshd -t`) and RELOADED (not restarted) so the current
# session survives. See deploy/server/README.md.
set -euo pipefail

if [[ $(id -u) -ne 0 ]]; then
  echo "bootstrap.sh must run as root" >&2
  exit 1
fi

DEPLOY_PUBKEY="${DEPLOY_PUBKEY:-}"
DEPLOY_USER=deploy
KLOPINO_ROOT=/srv/klopino
SWAP_FILE=/swapfile
SWAP_SIZE_MB=2048
EDGE_NETWORK=klopino-edge

log() { printf '\n==> %s\n' "$*"; }

# ---------------------------------------------------------------------------
log "apt: update + dist-upgrade + packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold dist-upgrade
# Ubuntu's own docker.io / docker-compose-v2 — NOT Docker's apt repo (it may not
# carry a brand-new Ubuntu release).
apt-get -y -q install \
  docker.io docker-compose-v2 rclone fail2ban ufw rsync unattended-upgrades ca-certificates
apt-get -y -q autoremove

# ---------------------------------------------------------------------------
log "unattended-upgrades: security updates on"
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
systemctl enable --now unattended-upgrades >/dev/null

# ---------------------------------------------------------------------------
log "timezone Europe/Belgrade + journald cap"
if [[ $(timedatectl show -p Timezone --value) != "Europe/Belgrade" ]]; then
  timedatectl set-timezone Europe/Belgrade
fi
mkdir -p /etc/systemd/journald.conf.d
if [[ ! -f /etc/systemd/journald.conf.d/90-klopino.conf ]]; then
  cat >/etc/systemd/journald.conf.d/90-klopino.conf <<'EOF'
[Journal]
SystemMaxUse=300M
EOF
  systemctl restart systemd-journald
fi

# ---------------------------------------------------------------------------
log "swap: ${SWAP_SIZE_MB} MB at ${SWAP_FILE}"
if [[ ! -f "$SWAP_FILE" ]]; then
  fallocate -l "${SWAP_SIZE_MB}M" "$SWAP_FILE"
  chmod 600 "$SWAP_FILE"
  mkswap "$SWAP_FILE" >/dev/null
fi
if ! grep -q "^${SWAP_FILE} " /etc/fstab; then
  echo "${SWAP_FILE} none swap sw 0 0" >>/etc/fstab
fi
if ! swapon --show=NAME --noheadings | grep -qx "$SWAP_FILE"; then
  swapon "$SWAP_FILE"
fi
cat >/etc/sysctl.d/90-klopino.conf <<'EOF'
vm.swappiness=10
EOF
sysctl -q -p /etc/sysctl.d/90-klopino.conf

# ---------------------------------------------------------------------------
log "ufw: deny in / allow out / 22, 80, 443"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 443/udp >/dev/null # HTTP/3
# Only enable once the 22 rule exists (it does — see above).
ufw --force enable >/dev/null

# ---------------------------------------------------------------------------
log "fail2ban: sshd jail"
if [[ ! -f /etc/fail2ban/jail.local ]]; then
  cat >/etc/fail2ban/jail.local <<'EOF'
[sshd]
enabled = true
EOF
fi
systemctl enable --now fail2ban >/dev/null
systemctl restart fail2ban

# ---------------------------------------------------------------------------
log "docker: enabled + ${EDGE_NETWORK} network"
systemctl enable --now docker >/dev/null
if ! docker network inspect "$EDGE_NETWORK" >/dev/null 2>&1; then
  docker network create "$EDGE_NETWORK" >/dev/null
fi

# ---------------------------------------------------------------------------
log "user ${DEPLOY_USER}: docker group + authorized_keys"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash "$DEPLOY_USER"
fi
usermod -aG docker "$DEPLOY_USER"
DEPLOY_HOME=$(getent passwd "$DEPLOY_USER" | cut -d: -f6)
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$DEPLOY_HOME/.ssh"
# authorized_keys = union of root's keys (admin) + the dedicated deploy key.
{
  cat /root/.ssh/authorized_keys
  if [[ -n "$DEPLOY_PUBKEY" ]]; then echo "$DEPLOY_PUBKEY"; fi
  if [[ -f "$DEPLOY_HOME/.ssh/authorized_keys" ]]; then cat "$DEPLOY_HOME/.ssh/authorized_keys"; fi
} | grep -E '^(ssh-|ecdsa-|sk-)' | sort -u >"$DEPLOY_HOME/.ssh/authorized_keys.new"
install -m 600 -o "$DEPLOY_USER" -g "$DEPLOY_USER" \
  "$DEPLOY_HOME/.ssh/authorized_keys.new" "$DEPLOY_HOME/.ssh/authorized_keys"
rm -f "$DEPLOY_HOME/.ssh/authorized_keys.new"
if [[ -z "$DEPLOY_PUBKEY" ]]; then
  echo "WARN: DEPLOY_PUBKEY not set — deploy user only has root's keys" >&2
fi

# ---------------------------------------------------------------------------
log "directories under ${KLOPINO_ROOT}"
for d in edge staging prod static/staging/web static/staging/site static/prod/web static/prod/site; do
  install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$KLOPINO_ROOT/$d"
done
chown "$DEPLOY_USER:$DEPLOY_USER" "$KLOPINO_ROOT" "$KLOPINO_ROOT/static" \
  "$KLOPINO_ROOT/static/staging" "$KLOPINO_ROOT/static/prod"
# Placeholder only into EMPTY static dirs — a re-run never overwrites a deploy.
for d in static/staging/web static/staging/site static/prod/web static/prod/site; do
  dir="$KLOPINO_ROOT/$d"
  if [[ -z $(ls -A "$dir") ]]; then
    cat >"$dir/index.html" <<'EOF'
<!doctype html>
<html lang="sr"><head><meta charset="utf-8"><title>Klopino</title></head>
<body><p>Klopino — uskoro</p></body></html>
EOF
    chown "$DEPLOY_USER:$DEPLOY_USER" "$dir/index.html"
  fi
done

# ---------------------------------------------------------------------------
log "cron: nightly backups (/etc/cron.d/klopino-backup)"
# /srv/klopino/backup.sh itself is shipped by the deploy workflow (every env
# deploy copies deploy/server/{backup,restore}.sh); the cron entry only points
# at it. 03:15 Europe/Belgrade (system timezone), as `deploy` (docker group).
cat >/etc/cron.d/klopino-backup <<CRON
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
15 3 * * * ${DEPLOY_USER} ${KLOPINO_ROOT}/backup.sh >>${KLOPINO_ROOT}/backup.log 2>&1
CRON
chmod 644 /etc/cron.d/klopino-backup
if [[ ! -x "$KLOPINO_ROOT/backup.sh" ]]; then
  echo "WARN: $KLOPINO_ROOT/backup.sh not present yet — it arrives with the first deploy" >&2
fi

# ---------------------------------------------------------------------------
log "sshd hardening drop-in (validated, reload not restart)"
SSHD_DROPIN=/etc/ssh/sshd_config.d/90-klopino.conf
cat >"$SSHD_DROPIN.new" <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
if ! cmp -s "$SSHD_DROPIN.new" "$SSHD_DROPIN" 2>/dev/null; then
  mv "$SSHD_DROPIN.new" "$SSHD_DROPIN"
  sshd -t
  systemctl reload ssh
else
  rm -f "$SSHD_DROPIN.new"
fi

# ---------------------------------------------------------------------------
log "SUMMARY"
echo "--- ufw"; ufw status
echo "--- swap"; swapon --show; sysctl vm.swappiness
echo "--- docker"; docker --version; docker compose version
echo "--- networks"; docker network ls --format '{{.Name}}'
echo "--- timezone: $(timedatectl show -p Timezone --value)"
echo "--- deploy authorized_keys: $(wc -l <"$DEPLOY_HOME/.ssh/authorized_keys") key(s)"
echo "--- backup cron: $(tail -1 /etc/cron.d/klopino-backup)"
echo "--- fail2ban jails: $(fail2ban-client status | grep 'Jail list' | sed 's/.*:\s*//')"
echo "bootstrap done"
