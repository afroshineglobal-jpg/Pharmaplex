# Putting PharmaPlex on the VPS (129.121.148.223)

These steps follow the VPS protection plan. They keep Estatium, VMS,
soulharb.com, their nginx sites and the host PostgreSQL 16 untouched.
**Do one step at a time and check the three live sites after each one.**

| Step | Who | What | Undo |
| --- | --- | --- | --- |
| 0a | You, in the provider panel | Take a snapshot of the whole VPS | Restore the snapshot |
| 0b | You, over SSH | Change the root password to a long random one (20+ characters, kept in a password manager): `passwd`. Keep this SSH session open until you have logged in again in a second window | Set it again |
| 1 | You run `01-protect.sh` as root | Backup to /root/backups, fail2ban for SSH, remove the stale port 3000 firewall rule | `apt remove fail2ban`; `ufw allow 3000` |
| 1b | You, from your PC | Copy the backup off the server: `scp root@129.121.148.223:/root/backups/pre-pharmaplex-*.tar.gz .` | |
| 1c | You, in a quiet hour | `reboot` to apply the 29 pending updates, then check the three sites and `pm2 list` | Restore the snapshot |
| 2 | You run `02-install-docker.sh` as root | Docker, log rotation, the `pharmaplex` user and /opt/pharmaplex | `apt remove docker-ce` |
| 3 | You run `03-deploy.sh` as `pharmaplex` | Pull the images from GitHub and start PharmaPlex on 127.0.0.1:4101 | `docker compose down` |
| 4 | You run `04-nginx-site.sh` as root | Add the pharmaplex.afroshineglobal.com nginx site and its certificate | Remove /etc/nginx/sites-enabled/pharmaplex, `nginx -t`, reload |

## Before step 3

1. The code must be on GitHub's `main` branch, so CI publishes the images.
2. Create a GitHub token with only `read:packages`, then on the server as `pharmaplex`:
   `echo <token> | docker login ghcr.io -u afroshineglobal-jpg --password-stdin`
3. Copy `compose.yml` and `03-deploy.sh` into /opt/pharmaplex.

## Before step 4

Add a DNS A record: `pharmaplex.afroshineglobal.com` → `129.121.148.223`.
Copy `nginx-pharmaplex.conf` and `04-nginx-site.sh` into the same folder on the server.

## Updating later

As `pharmaplex`: `cd /opt/pharmaplex && bash 03-deploy.sh`. It pulls the
newest images from `main` and restarts only the PharmaPlex containers.

## Memory budget

| Container | Cap |
| --- | --- |
| postgres | 768 MB |
| api | 512 MB |
| redis | 192 MB |
| web | 64 MB |
| Total | about 1.5 GB of the 3.8 GB |
