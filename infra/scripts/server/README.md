# infra/scripts/server

Scripts that run on the VPS (P0A). They are copied to the server, never run
on a developer machine.

| File            | Installed as                    | Does                                                                                                                                                        |
| --------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `install-a3.sh` | run once by root                | P0A step A3: users (`pharmaplex`, `ppx-deploy`, `ppx-backup`), `/opt/pharmaplex` and `/srv/pharmaplex` folders, logs, the wrappers below and the sudo rules |
| `ppx`           | `/opt/pharmaplex/bin/ppx`       | Docker for the PharmaPlex compose projects only (`ppx-prod`, `ppx-staging`, `ppx-monitoring`)                                                               |
| `ppx-nginx`     | `/opt/pharmaplex/bin/ppx-nginx` | Installs, tests, rolls back or disables PharmaPlex's own nginx files; never reloads after a failed `nginx -t`                                               |
| `ppx-guard`     | `/opt/pharmaplex/bin/ppx-guard` | Checks soulharb, vms and estatium against their baseline                                                                                                    |

| `install-staging.sh` | run by root | P0A step A6: puts `compose.staging.yml` in `/opt/pharmaplex/staging/compose.yml` and, the first time, writes `.env` with random secrets |
| `certbot-deploy-hook.sh` | `/etc/letsencrypt/renewal-hooks/deploy/pharmaplex.sh` | After a PharmaPlex certificate renews: `nginx -t`, then reload only if it passes |

The read-only audit (`../p0a-audit.sh`) is run before any of these.
