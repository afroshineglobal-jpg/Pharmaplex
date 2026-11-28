#!/usr/bin/env bash
# PharmaPlex VPS step 3: start (or update) PharmaPlex in Docker.
# Run as the pharmaplex user from /opt/pharmaplex, with compose.yml next to it:
#   sudo -iu pharmaplex
#   cd /opt/pharmaplex && bash 03-deploy.sh
#
# First run: creates .env with random secrets. The images are private on
# GitHub, so log in once with a GitHub token that has read:packages:
#   echo <token> | docker login ghcr.io -u afroshineglobal-jpg --password-stdin
#
# Afterwards, run it again to update to the latest images. Set PHARMAPLEX_TAG
# in .env to pin a version (a commit sha) instead of "main".
set -euo pipefail
cd "$(dirname "$0")"

[ "$(id -un)" = "pharmaplex" ] || { echo "Run as the pharmaplex user"; exit 1; }
[ -f compose.yml ] || { echo "compose.yml is missing in $(pwd)"; exit 1; }

if [ ! -f .env ]; then
  umask 077
  cat > .env <<ENV
POSTGRES_USER=pharmaplex
POSTGRES_PASSWORD=$(openssl rand -hex 24)
POSTGRES_DB=pharmaplex
REDIS_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
SEED_DEMO=true
DEMO_PASSWORD=Demo@2026!
PHARMAPLEX_TAG=main
ENV
  echo "Created .env with new random secrets (readable only by pharmaplex)."
fi

docker compose pull
docker compose up -d --remove-orphans

echo "Waiting for the API to report healthy..."
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:4101/api/health 2>/dev/null | grep -q '"status":"ok"'; then
    echo "PharmaPlex is up on 127.0.0.1:4101."
    docker compose ps
    docker stats --no-stream --format '{{.Name}} {{.MemUsage}}'
    exit 0
  fi
  sleep 4
done
echo "PharmaPlex did not become healthy in 2 minutes. Recent API logs:"
docker compose logs --tail 50 api
exit 1
