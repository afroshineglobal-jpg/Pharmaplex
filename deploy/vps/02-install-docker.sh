#!/usr/bin/env bash
# PharmaPlex VPS step 2: install Docker and prepare /opt/pharmaplex.
# Run only after step 1 and the provider snapshot.
#
# What it does:
#   1. Installs Docker Engine and the compose plugin from Docker's apt repo.
#   2. Sets Docker log rotation (10 MB x 3 files per container).
#   3. Creates a non-root "pharmaplex" user that may run Docker, and
#      /opt/pharmaplex owned by it.
# It does not touch nginx, the host PostgreSQL or the other sites.
# Note: Docker adds its own firewall rules. PharmaPlex's compose file binds
# every port to 127.0.0.1, so nothing becomes public.
#
# Run as root:  bash 02-install-docker.sh 2>&1 | tee docker.log
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "Run as root"; exit 1; }

echo "== 1. Docker Engine =="
if ! command -v docker >/dev/null; then
  DEBIAN_FRONTEND=noninteractive apt-get update -q
  DEBIAN_FRONTEND=noninteractive apt-get install -y -q ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  DEBIAN_FRONTEND=noninteractive apt-get update -q
  DEBIAN_FRONTEND=noninteractive apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
else
  echo "Docker already installed: $(docker --version)"
fi

echo "== 2. Log rotation =="
mkdir -p /etc/docker
if [ ! -f /etc/docker/daemon.json ]; then
  cat > /etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
JSON
  systemctl restart docker
fi
systemctl enable --now docker

echo "== 3. pharmaplex user and folder =="
id pharmaplex >/dev/null 2>&1 || useradd --create-home --shell /bin/bash pharmaplex
usermod -aG docker pharmaplex
mkdir -p /opt/pharmaplex
chown pharmaplex:pharmaplex /opt/pharmaplex
chmod 750 /opt/pharmaplex

docker version --format 'Docker {{.Server.Version}} is running'
docker compose version
echo "Done. Check the other sites still answer, then go to step 3."
