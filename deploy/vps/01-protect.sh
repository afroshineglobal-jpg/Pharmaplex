#!/usr/bin/env bash
# PharmaPlex VPS step 1: protect the server BEFORE PharmaPlex is installed.
# Follows Phase 1 of the VPS protection plan.
#
# What it does:
#   1. Backs up the Estatium database, app folders, nginx and certificates to
#      /root/backups/pre-pharmaplex-<date>.tar.gz (copy it off the server after).
#   2. Installs fail2ban for SSH: 5 wrong passwords in 10 minutes = 1 hour ban.
#   3. Removes the stale UFW rule for port 3000.
# What it does NOT do (do these yourself, see deploy/vps/README.md):
#   - the provider snapshot, the root password change, the reboot,
#   - removing the port 4000 rule (needs a check that nothing uses it).
# It never stops, restarts or edits Estatium, VMS, soulharb.com, nginx sites
# or the host PostgreSQL.
#
# Run as root:  bash 01-protect.sh 2>&1 | tee protect.log
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "Run as root"; exit 1; }

STAMP=$(date +%Y%m%d-%H%M)
BACKUP_DIR=/root/backups
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
WORK=$(mktemp -d)

echo "== 1. Backup =="
if sudo -u postgres psql -lqt | cut -d'|' -f1 | grep -qw estatium; then
  sudo -u postgres pg_dump --format=custom estatium > "$WORK/estatium.dump"
  echo "Dumped database estatium ($(du -h "$WORK/estatium.dump" | cut -f1))"
else
  echo "Database estatium not found, skipped"
fi
sudo -u postgres pg_dumpall --globals-only > "$WORK/postgres-globals.sql"

PATHS=()
for p in /opt/estatium /root/VMS /var/www /etc/nginx /etc/letsencrypt /etc/cron.d; do
  [ -e "$p" ] && PATHS+=("$p")
done
tar --exclude='node_modules' -czf "$BACKUP_DIR/pre-pharmaplex-$STAMP.tar.gz" \
  -C "$WORK" . "${PATHS[@]}"
chmod 600 "$BACKUP_DIR/pre-pharmaplex-$STAMP.tar.gz"
rm -r "$WORK"
echo "Backup written: $BACKUP_DIR/pre-pharmaplex-$STAMP.tar.gz ($(du -h "$BACKUP_DIR/pre-pharmaplex-$STAMP.tar.gz" | cut -f1))"

echo "== 2. fail2ban for SSH =="
DEBIAN_FRONTEND=noninteractive apt-get update -q
DEBIAN_FRONTEND=noninteractive apt-get install -y -q fail2ban
cat > /etc/fail2ban/jail.d/sshd-pharmaplex.local <<'JAIL'
[sshd]
enabled  = true
backend  = systemd
# Ubuntu 24.04 names the unit ssh.service, not sshd.service
journalmatch = _SYSTEMD_UNIT=ssh.service + _COMM=sshd
maxretry = 5
findtime = 10m
bantime  = 1h
JAIL
systemctl enable --now fail2ban
systemctl restart fail2ban
sleep 2
fail2ban-client status sshd

echo "== 3. Firewall: remove the stale port 3000 rule =="
for rule in 3000 3000/tcp; do
  if ufw status | grep -qE "^${rule}[[:space:]]"; then
    ufw --force delete allow "$rule" || true
  fi
done
ufw status numbered

echo
echo "Done. Next: copy the backup off the server, for example from your PC:"
echo "  scp root@129.121.148.223:$BACKUP_DIR/pre-pharmaplex-$STAMP.tar.gz ."
