#!/usr/bin/env bash
# PharmaPlex P0A step A3: users, folders, wrappers and sudo rules.
#
# Run as root from the folder this file is in:   bash install-a3.sh
#
# Safe to run more than once. It does NOT touch nginx, the other sites, the
# Docker daemon or the running PharmaPlex containers. The current deployment
# (/opt/pharmaplex/compose.yml, .env, 03-deploy.sh) keeps working until it is
# moved into the new layout in step A10; the pharmaplex user also stays in the
# docker group until then, because 03-deploy.sh needs it.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT=/opt/pharmaplex
DATA=/srv/pharmaplex
say() { printf '\n== %s ==\n' "$1"; }

[ "$(id -u)" -eq 0 ] || { echo "Run as root"; exit 1; }
for f in ppx ppx-guard ppx-nginx; do [ -f "$HERE/$f" ] || { echo "$f is missing next to this script"; exit 1; }; done

say "1. Users"
id pharmaplex >/dev/null 2>&1 || useradd --create-home --shell /bin/bash pharmaplex
if ! id ppx-deploy >/dev/null 2>&1; then
  # GitHub Actions logs in as this user (step A8); its SSH key gets a forced command then.
  useradd --create-home --shell /bin/bash --gid pharmaplex ppx-deploy
  passwd -l ppx-deploy >/dev/null
fi
if ! id ppx-backup >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin ppx-backup
fi
id pharmaplex; id ppx-deploy; id ppx-backup

say "2. Configuration folders (/opt/pharmaplex)"
# The top folder becomes root-owned, so nobody but root can replace bin/.
# The existing files inside keep their owner and keep working.
chown root:root "$ROOT"
chmod 0755 "$ROOT"
install -d -o root -g root -m 0755 "$ROOT/bin" "$ROOT/nginx" "$ROOT/nginx/previous" "$ROOT/nginx/next" "$ROOT/guard" "$ROOT/audit"
install -d -o root -g pharmaplex -m 0750 "$ROOT/prod" "$ROOT/staging" "$ROOT/monitoring" "$ROOT/backup"
install -d -o root -g pharmaplex -m 0750 "$ROOT/prod/secrets" "$ROOT/staging/secrets"
cp -n /root/p0a-audit-*.txt "$ROOT/audit/" 2>/dev/null || true

say "3. Data folders (/srv/pharmaplex)"
install -d -o root -g root -m 0755 "$DATA" "$DATA/prod" "$DATA/staging" "$DATA/backups"
for env in prod staging; do
  # postgres:18-alpine runs as uid 70 and must be able to enter its own folder
  # (the image only fixes the owner of the 18/docker folder inside it).
  install -d -o 70 -g 70 -m 0700 "$DATA/$env/postgres" "$DATA/$env/postgres-wal"
  # redis:7-alpine fixes its own folder's owner (uid 999) on start.
  install -d -o root -g root -m 0700 "$DATA/$env/redis"
  # The MinIO image runs as user 65532 and does not fix its own folder's owner.
  install -d -o 65532 -g 65532 -m 0700 "$DATA/$env/minio"
done
install -d -o ppx-backup -g pharmaplex -m 0750 "$DATA/backups/local"

say "4. Logs and the ACME webroot"
install -d -o root -g pharmaplex -m 0750 /var/log/pharmaplex /var/log/pharmaplex/nginx
install -d -o root -g root -m 0755 /var/www/pharmaplex-acme
cat > /etc/logrotate.d/pharmaplex <<'ROT'
/var/log/pharmaplex/*.log /var/log/pharmaplex/nginx/*.log {
    weekly
    rotate 8
    compress
    delaycompress
    missingok
    notifempty
    su root pharmaplex
    create 0640 root pharmaplex
    sharedscripts
    postrotate
        [ -s /run/nginx.pid ] && kill -USR1 "$(cat /run/nginx.pid)" || true
    endscript
}
ROT

say "5. Wrappers (/opt/pharmaplex/bin, root-owned)"
for f in ppx ppx-guard ppx-nginx; do
  install -o root -g root -m 0755 "$HERE/$f" "$ROOT/bin/$f"
done
for f in ppx ppx-guard ppx-nginx; do ln -sfn "$ROOT/bin/$f" "/usr/local/bin/$f"; done
ls -la "$ROOT/bin"

say "6. Sudo rules (exact wrappers only)"
cat > /tmp/pharmaplex.sudoers <<'SUDO'
# PharmaPlex (P0A design, section 2): wrappers only, nothing else as root.
pharmaplex ALL=(root) NOPASSWD: /opt/pharmaplex/bin/ppx, /opt/pharmaplex/bin/ppx-guard, /opt/pharmaplex/bin/ppx-nginx list, /opt/pharmaplex/bin/ppx-nginx test
SUDO
visudo -cf /tmp/pharmaplex.sudoers
install -o root -g root -m 0440 /tmp/pharmaplex.sudoers /etc/sudoers.d/pharmaplex
rm -f /tmp/pharmaplex.sudoers
visudo -c >/dev/null && echo "sudoers valid"
sudo -l -U pharmaplex | tail -3

say "7. Baseline of the neighbour sites"
"$ROOT/bin/ppx-guard" baseline || echo "(baseline not saved: a site did not answer; run ppx-guard baseline again later)"

say "Done"
echo "Check: the three other sites still answer (ppx-guard check), and the current PharmaPlex too."
"$ROOT/bin/ppx-guard" check || true
