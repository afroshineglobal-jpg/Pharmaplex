#!/usr/bin/env bash
# PharmaPlex pre-deployment VPS inventory. READ-ONLY: it changes, stops, installs nothing.
# Run with:  sudo bash vps-inventory.sh > inventory.txt 2>&1
# Secrets: env values and config contents are NOT printed, only names/paths.

sec() { printf '\n===== %s =====\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }

sec "SYSTEM";        hostnamectl 2>/dev/null || uname -a; cat /etc/os-release | head -4; uptime
sec "CPU / RAM";     nproc; free -h; swapon --show
sec "DISK";          df -hT -x tmpfs -x devtmpfs -x squashfs; lsblk -o NAME,SIZE,TYPE,MOUNTPOINT
sec "BIG DIRS";      du -xsh /var/lib/* /srv/* /opt/* /home/* 2>/dev/null | sort -rh | head -20

sec "LISTENING PORTS"; ss -tulpn
sec "FIREWALL (ufw)";  have ufw && ufw status verbose
sec "FIREWALL (nft/iptables summary)"; (have nft && nft list ruleset | grep -E 'table|chain|policy|dport' | head -80) || iptables -S | head -80
sec "FAIL2BAN";        have fail2ban-client && fail2ban-client status

sec "RUNNING SERVICES"; systemctl list-units --type=service --state=running --no-pager
sec "ENABLED SERVICES"; systemctl list-unit-files --state=enabled --no-pager
sec "TIMERS";           systemctl list-timers --all --no-pager
sec "CRON";             ls -la /etc/cron.* /var/spool/cron/crontabs 2>/dev/null; for u in $(cut -d: -f1 /etc/passwd); do c=$(crontab -l -u "$u" 2>/dev/null | grep -v '^#'); [ -n "$c" ] && echo "-- $u --" && echo "$c"; done

sec "DOCKER"
if have docker; then
  docker version --format 'Server {{.Server.Version}}'; docker info 2>/dev/null | grep -E 'Storage Driver|Docker Root Dir|Cgroup|Containers|Images'
  docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'
  echo "-- networks --"; docker network ls
  echo "-- volumes --"; docker volume ls
  echo "-- resource limits / restart policy --"
  for c in $(docker ps -q); do docker inspect -f '{{.Name}} mem={{.HostConfig.Memory}} cpus={{.HostConfig.NanoCpus}} restart={{.HostConfig.RestartPolicy.Name}} net={{.HostConfig.NetworkMode}}' "$c"; done
  echo "-- compose projects --"; docker compose ls 2>/dev/null
  echo "-- usage --"; docker system df; docker stats --no-stream
else echo "docker not installed"; fi
sec "OTHER RUNTIMES"; for b in podman kubectl k3s node pm2 python3 php java nginx apache2 caddy traefik psql mysql mongod redis-server; do have $b && echo "$b: $(command -v $b)"; done
have pm2 && pm2 list

sec "REVERSE PROXY"
for d in /etc/nginx/sites-enabled /etc/nginx/conf.d /etc/apache2/sites-enabled /etc/caddy; do [ -d "$d" ] && echo "-- $d --" && ls -la "$d"; done
[ -d /etc/nginx ] && grep -rhE '^\s*(server_name|listen|proxy_pass|root)\b' /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | sort -u
[ -f /etc/caddy/Caddyfile ] && grep -vE '^\s*#' /etc/caddy/Caddyfile | grep -E '\{|reverse_proxy|root'
sec "TLS CERTS"; have certbot && certbot certificates 2>/dev/null; ls /etc/letsencrypt/live 2>/dev/null

sec "DATABASES"
have psql && (sudo -u postgres psql -Atc "select version();" ; sudo -u postgres psql -Atc "select datname, pg_size_pretty(pg_database_size(datname)) from pg_database;") 2>/dev/null
have mysql && mysql -Ne "select version(); show databases;" 2>/dev/null
have redis-cli && redis-cli INFO server 2>/dev/null | grep -E 'redis_version|tcp_port'

sec "USERS WITH SHELL"; grep -vE 'nologin|false$' /etc/passwd
sec "SUDO / DOCKER GROUP"; getent group sudo docker
sec "SSH CONFIG"; sshd -T 2>/dev/null | grep -Ei '^(port|permitrootlogin|passwordauthentication|pubkeyauthentication|allowusers)'
sec "RECENT LOGINS"; last -n 15 2>/dev/null

sec "BACKUP HINTS"; ls -la /var/backups 2>/dev/null | head; for b in restic borg rclone duplicity pgbackrest; do have $b && echo "$b installed"; done
sec "UPDATES"; (apt list --upgradable 2>/dev/null | wc -l) ; [ -f /var/run/reboot-required ] && echo "REBOOT REQUIRED"
sec "DONE"
