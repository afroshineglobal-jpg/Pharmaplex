#!/usr/bin/env bash
# PharmaPlex P0A step A6: put the staging stack in place.
#
# Run as root from the folder this file is in:   bash install-staging.sh
# Copies compose.staging.yml to /opt/pharmaplex/staging/compose.yml and, the
# first time only, writes /opt/pharmaplex/staging/.env with new random
# secrets. It does not start anything: then run   sudo ppx staging up
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
DIR=/opt/pharmaplex/staging
[ "$(id -u)" -eq 0 ] || { echo "Run as root"; exit 1; }
[ -f "$HERE/compose.staging.yml" ] || { echo "compose.staging.yml is missing next to this script"; exit 1; }
[ -x /opt/pharmaplex/bin/ppx ] || { echo "Run install-a3.sh first"; exit 1; }

install -o root -g pharmaplex -m 0640 "$HERE/compose.staging.yml" "$DIR/compose.yml"
echo "installed $DIR/compose.yml"

if [ ! -f "$DIR/.env" ]; then
  umask 027
  cat > "$DIR/.env" <<ENV
# PharmaPlex staging settings. Secrets were generated on $(date -u +%F); keep this file private.
PHARMAPLEX_TAG=main
LOG_LEVEL=info
POSTGRES_PASSWORD=$(openssl rand -hex 24)
REDIS_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
MINIO_ROOT_PASSWORD=$(openssl rand -hex 24)
DEMO_PASSWORD=Demo@2026!
ENV
  chown root:pharmaplex "$DIR/.env"
  chmod 0640 "$DIR/.env"
  echo "created $DIR/.env with new random secrets"
else
  echo "$DIR/.env already exists; kept as it is"
fi

/opt/pharmaplex/bin/ppx staging config
echo "Next: sudo ppx staging up"
