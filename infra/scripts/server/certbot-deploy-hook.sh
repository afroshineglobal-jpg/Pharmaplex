#!/bin/sh
# /etc/letsencrypt/renewal-hooks/deploy/pharmaplex.sh
# After Certbot renews a PharmaPlex certificate, reload nginx, but only if
# its configuration tests clean. Other sites' certificates are ignored here.
case "${RENEWED_LINEAGE:-}" in
  */pharmaplex|*/pharmaplex-staging) ;;
  *) exit 0 ;;
esac
if nginx -t >/dev/null 2>&1; then
  systemctl reload nginx
  echo "$(date -u +%FT%TZ) renewed ${RENEWED_LINEAGE}; nginx reloaded" >> /var/log/pharmaplex/certbot.log
else
  echo "$(date -u +%FT%TZ) renewed ${RENEWED_LINEAGE}; nginx -t FAILED, not reloaded" >> /var/log/pharmaplex/certbot.log
fi
