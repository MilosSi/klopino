# deploy/server — VPS bootstrap

`bootstrap.sh` turns a fresh Ubuntu 26.04 VPS into the klopino host. It is the
ONLY way the server is configured — if a change is not in this script, it did
not happen. The server is disposable: bootstrap + `deploy/` + GitHub
Environment secrets rebuild it from scratch.

## What it does (in order)

1. `apt dist-upgrade`; installs `docker.io docker-compose-v2 rclone fail2ban
   ufw rsync unattended-upgrades ca-certificates` from Ubuntu's repos (NOT
   Docker's apt repo — it may not carry a brand-new Ubuntu release); enables
   unattended security upgrades.
2. Timezone `Europe/Belgrade`; journald capped at `SystemMaxUse=300M`.
3. 2 GB swapfile `/swapfile` (+ fstab), `vm.swappiness=10`.
4. ufw: default deny incoming / allow outgoing; allow `OpenSSH`, `80/tcp`,
   `443/tcp`, `443/udp` (HTTP/3); enabled only AFTER the 22 rule exists.
5. fail2ban with the default `sshd` jail (`/etc/fail2ban/jail.local`).
6. Docker enabled; external network `klopino-edge` (shared by Caddy and the
   `api` containers of both app stacks).
7. User `deploy` (no password, bash, `docker` group). Its
   `~/.ssh/authorized_keys` = root's keys (admin) ∪ `DEPLOY_PUBKEY` (the
   dedicated GitHub Actions key) ∪ whatever was already there — deduplicated.
   `deploy` has NO sudo; everything it needs is reachable via the docker
   socket and `/srv/klopino`.
8. `/srv/klopino/{edge,staging,prod}` and
   `/srv/klopino/static/{staging,prod}/{web,site}` owned by `deploy`. A
   placeholder `index.html` („Klopino — uskoro") is written ONLY into an
   empty static dir, so a re-run never clobbers a deployed bundle.
9. sshd drop-in `/etc/ssh/sshd_config.d/90-klopino.conf`:
   `PasswordAuthentication no`, `KbdInteractiveAuthentication no`,
   `PermitRootLogin prohibit-password`. Validated with `sshd -t`, then
   `systemctl reload ssh` (reload, not restart — the running session survives).
10. Prints a summary (ufw, swap, docker/compose versions, networks, key count).

## Running / re-running

```sh
scp deploy/server/bootstrap.sh root@<SERVER_HOST>:/root/
ssh root@<SERVER_HOST> "DEPLOY_PUBKEY='$(cat ~/.ssh/klopino-deploy.pub)' bash /root/bootstrap.sh"
```

Idempotent: every step checks its precondition; a second run reports
`0 upgraded, 0 newly installed` and changes nothing.
`DEPLOY_PUBKEY` may be omitted on re-runs — existing keys are preserved — but
passing it is harmless.

Then bring the edge stack up (Caddy + Uptime Kuma):

```sh
rsync -az -e "ssh -i ~/.ssh/klopino-deploy" deploy/edge/ deploy@<SERVER_HOST>:/srv/klopino/edge/
ssh -i ~/.ssh/klopino-deploy deploy@<SERVER_HOST> 'cd /srv/klopino/edge && docker compose up -d'
```

Caddy obtains Let's Encrypt certs for every host in the Caddyfile that
resolves to the server. A host whose DNS record does not exist yet (e.g.
`status.klopino.example` before its DNS record is created) just logs ACME errors and retries with backoff —
it does NOT block the other hosts.

## Lockout safety (read before touching ssh/ufw)

- Root keeps key-based login; only password/keyboard-interactive auth is off.
- `deploy` always contains root's authorized_keys, so the admin can log in as
  either user with `~/.ssh/id_ed25519`.
- ufw rules for 22 are added before `ufw --force enable`.
- sshd is reloaded only after `sshd -t` passes. Before closing the session
  that ran the script, open a SECOND terminal and verify:
  `ssh root@<SERVER_HOST> true` and
  `ssh -i ~/.ssh/klopino-deploy deploy@<SERVER_HOST> docker ps`.
- Last resort: the VPS provider console → server → rescue / VNC console.

## Deploy key

- Keypair lives on the admin machine: `~/.ssh/klopino-deploy` (private) and
  `~/.ssh/klopino-deploy.pub` (public, comment `klopino-deploy@github-actions`).
- The PRIVATE key is pasted into the GitHub Environments (`staging`,
  `production`) as secret `DEPLOY_SSH_KEY`. It is never committed.

### Rotating the deploy key

```sh
mv ~/.ssh/klopino-deploy ~/.ssh/klopino-deploy.old && mv ~/.ssh/klopino-deploy.pub ~/.ssh/klopino-deploy.pub.old
ssh-keygen -t ed25519 -f ~/.ssh/klopino-deploy -N "" -C "klopino-deploy@github-actions"
# add the new public key (bootstrap only ADDS keys):
ssh root@<SERVER_HOST> "DEPLOY_PUBKEY='$(cat ~/.ssh/klopino-deploy.pub)' bash /root/bootstrap.sh"
# remove the old one explicitly (the script never deletes keys on purpose):
ssh root@<SERVER_HOST> "sed -i '/klopino-deploy@github-actions/{/$(cut -d' ' -f2 ~/.ssh/klopino-deploy.pub | cut -c1-20)/!d}' /home/deploy/.ssh/authorized_keys"
# update DEPLOY_SSH_KEY in both GitHub Environments, then verify:
ssh -i ~/.ssh/klopino-deploy deploy@<SERVER_HOST> docker ps
ssh -i ~/.ssh/klopino-deploy.old deploy@<SERVER_HOST> true   # must FAIL
```
