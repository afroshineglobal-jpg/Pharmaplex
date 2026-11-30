#!/usr/bin/env bash
# PharmaPlex P0A pre-flight audit of the shared VPS (READ-ONLY).
#
# Changes nothing: no installs, no restarts, no config edits. It only reads
# and prints, and saves the same output to /root/p0a-audit-<date>.txt.
# Secrets are never printed: .env files show variable NAMES only.
#
# Run as root:   bash /root/p0a-audit.sh
set -u
export LC_ALL=C

OUT="/root/p0a-audit-$(date -u +%Y%m%d-%H%M).txt"
exec > >(tee "$OUT") 2>&1

section() { printf '\n===== %s =====\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }

section "WHEN"
date -u
uptime

section "CPU, MEMORY, SWAP"
echo "cpus: $(nproc)"
free -m
swapon --show 2>/dev/null
echo "-- top memory users (RSS MB) --"
ps -eo rss,comm --sort=-rss | head -12 | awk 'NR==1{print "RSS_MB COMMAND"; next}{printf "%6d %s\n", $1/1024, $2}'
if have sar; then
  echo "-- memory used over the last 7 days (sysstat, peak per day) --"
  for f in $(ls -1t /var/log/sysstat/sa[0-9]* 2>/dev/null | head -7); do
    sar -r -f "$f" 2>/dev/null | awk -v f="$f" '$0 ~ /^[0-9]/ && $4 ~ /^[0-9.]+$/ {if ($4+0>m) m=$4+0} END {if (m) printf "%s peak %%memused %.1f\n", f, m}'
  done
else
  echo "sysstat (sar) not installed: no 7-day history"
fi

section "DISK"
df -hT -x tmpfs -x devtmpfs -x squashfs
echo "-- largest directories --"
du -sh /opt/* /var/lib/docker /var/lib/postgresql /var/log /root 2>/dev/null | sort -rh | head -15

section "LISTENING PORTS"
ss -tlnp
echo "-- anything already on 127.0.0.1:18000-18999 (reserved for PharmaPlex)? --"
ss -tln | awk '{print $4}' | grep -E ':(18[0-9]{3})$' || echo "none: the range is free"

section "FIREWALL"
ufw status verbose 2>/dev/null || echo "ufw not available"

section "DOCKER"
if have docker; then
  docker version --format 'engine {{.Server.Version}}, client {{.Client.Version}}'
  docker compose version
  docker info --format 'data-root {{.DockerRootDir}} | cgroup {{.CgroupDriver}} v{{.CgroupVersion}} | logging {{.LoggingDriver}} | containers {{.Containers}} running {{.ContainersRunning}}'
  echo "-- /etc/docker/daemon.json --"
  cat /etc/docker/daemon.json 2>/dev/null || echo "(none)"
  echo "-- compose projects --"
  docker compose ls -a
  echo "-- containers --"
  docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'
  echo "-- live usage --"
  docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}'
  echo "-- networks and subnets --"
  for n in $(docker network ls -q); do
    docker network inspect "$n" --format '{{.Name}} {{range .IPAM.Config}}{{.Subnet}} {{end}} internal={{.Internal}}'
  done
  echo "-- does anything use 10.231.0.0/16 (planned for PharmaPlex networks)? --"
  (ip route; docker network inspect $(docker network ls -q) --format '{{range .IPAM.Config}}{{.Subnet}}{{"\n"}}{{end}}') 2>/dev/null | grep -E '10\.231\.' || echo "no: the range is free"
  echo "-- volumes --"
  docker volume ls
  echo "-- disk used by Docker --"
  docker system df
else
  echo "docker not installed"
fi

section "HOST NGINX"
nginx -v 2>&1
nginx -t 2>&1
echo "-- sites-enabled --"
ls -la /etc/nginx/sites-enabled/
echo "-- sites-available --"
ls -la /etc/nginx/sites-available/
echo "-- conf.d --"
ls -la /etc/nginx/conf.d/
echo "-- server names and listen lines --"
nginx -T 2>/dev/null | grep -E '^\s*(server_name|listen)\b' | sed 's/^\s*//' | sort | uniq -c
echo "-- global names that PharmaPlex must not clash with (map, limit_req_zone, upstream) --"
nginx -T 2>/dev/null | grep -E '^\s*(map|limit_req_zone|limit_conn_zone|upstream)\b' | sed 's/^\s*//' || true
echo "-- is \$connection_upgrade already defined? --"
nginx -T 2>/dev/null | grep -c 'connection_upgrade' || true
echo "-- default_server in use by --"
nginx -T 2>/dev/null | grep -B30 'default_server' | grep -E 'server_name' | sed 's/^\s*//' || true

section "CERTIFICATES"
if have certbot; then
  certbot --version 2>&1
  certbot certificates 2>/dev/null | grep -E 'Certificate Name|Domains|Expiry'
  echo "-- how each certificate renews --"
  grep -H -E '^(authenticator|installer|webroot_path)' /etc/letsencrypt/renewal/*.conf 2>/dev/null
  systemctl list-timers certbot.timer --no-pager 2>/dev/null | head -3
else
  echo "certbot not installed"
fi

section "EXISTING SITES (how they run)"
systemctl list-units --type=service --state=running --no-pager | grep -E 'estatium|nginx|postgres|pm2|docker' || true
have pm2 && pm2 list 2>/dev/null
echo "-- host PostgreSQL clusters --"
pg_lsclusters 2>/dev/null || echo "pg_lsclusters not available"

section "BASELINE HEALTH (status, seconds; 3 tries each)"
for url in https://soulharb.com https://vms.afroshineglobal.com https://estatium.afroshineglobal.com https://pharmaplex.afroshineglobal.com; do
  for i in 1 2 3; do
    printf '%s try %s: ' "$url" "$i"
    curl -s -o /dev/null -m 15 -w '%{http_code} %{time_total}\n' "$url" || echo "no answer"
  done
done

section "DNS FOR THE PHARMAPLEX NAMES"
for h in pharmaplex api.pharmaplex admin.pharmaplex staging.pharmaplex; do
  printf '%s.afroshineglobal.com -> ' "$h"
  (getent ahostsv4 "$h.afroshineglobal.com" | awk '{print $1}' | sort -u | tr '\n' ' ') 2>/dev/null
  echo
done
echo "(this server is 129.121.148.223)"

section "CURRENT PHARMAPLEX DEPLOYMENT"
id pharmaplex 2>/dev/null || echo "no pharmaplex user"
sudo -l -U pharmaplex 2>/dev/null | tail -5
ls -la /opt/pharmaplex 2>/dev/null || echo "no /opt/pharmaplex"
for f in /opt/pharmaplex/.env /opt/pharmaplex/*/.env; do
  [ -f "$f" ] && { echo "-- variable names in $f (values hidden) --"; grep -oE '^[A-Z0-9_]+=' "$f" | tr -d '=' | tr '\n' ' '; echo; }
done
if have docker; then
  echo "-- PharmaPlex containers, images and volumes --"
  docker ps -a --filter name=pharmaplex --format '{{.Names}} {{.Image}} {{.Status}}'
  docker images --format '{{.Repository}}:{{.Tag}} {{.Size}} {{.CreatedSince}}' | grep -i pharmaplex || true
  docker volume ls --format '{{.Name}}' | grep -i pharmaplex || true
fi
ls -la /etc/nginx/sites-enabled/ | grep -i pharmaplex || echo "no pharmaplex nginx site enabled"

section "OTHER"
echo "-- users with a login shell --"
awk -F: '$7 ~ /(bash|sh|zsh)$/ {print $1, $6}' /etc/passwd
echo "-- cron files --"
ls /etc/cron.d/
echo "-- pending security updates --"
(apt list --upgradable 2>/dev/null | grep -c -i security) || true

section "DONE"
echo "Saved to $OUT"
