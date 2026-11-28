#!/usr/bin/env bash
# PharmaPlex VPS step 4: add ONE new nginx site and its certificate.
# Needs a DNS A record: pharmaplex.afroshineglobal.com -> 129.121.148.223.
#
# It never edits the estatium, soulharb or vms site files. It backs up
# /etc/nginx first, and only reloads nginx after "nginx -t" passes. If the
# test fails, it removes the new site again and leaves nginx as it was.
#
# Run as root from the folder holding nginx-pharmaplex.conf:
#   bash 04-nginx-site.sh you@example.com
set -euo pipefail

DOMAIN=pharmaplex.afroshineglobal.com
EMAIL=${1:?Give an email address for certificate expiry notices}
[ "$(id -u)" -eq 0 ] || { echo "Run as root"; exit 1; }
[ -f nginx-pharmaplex.conf ] || { echo "nginx-pharmaplex.conf not found here"; exit 1; }

if ! getent ahostsv4 "$DOMAIN" | grep -q '129.121.148.223'; then
  echo "DNS for $DOMAIN does not point to 129.121.148.223 yet. Add the A record and retry."
  exit 1
fi

STAMP=$(date +%Y%m%d-%H%M)
mkdir -p /root/backups
tar -czf "/root/backups/nginx-before-pharmaplex-$STAMP.tar.gz" /etc/nginx
echo "Backed up /etc/nginx to /root/backups/nginx-before-pharmaplex-$STAMP.tar.gz"

install -m 644 nginx-pharmaplex.conf /etc/nginx/sites-available/pharmaplex
ln -sf /etc/nginx/sites-available/pharmaplex /etc/nginx/sites-enabled/pharmaplex

if ! nginx -t; then
  echo "nginx -t failed. Removing the PharmaPlex site; nginx was not reloaded."
  rm -f /etc/nginx/sites-enabled/pharmaplex
  exit 1
fi
systemctl reload nginx
echo "nginx reloaded with the PharmaPlex site."

certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --redirect
nginx -t && systemctl reload nginx
echo "Done: https://$DOMAIN"
