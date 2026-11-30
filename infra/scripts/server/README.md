# infra/scripts/server

Scripts that run on the VPS (P0A). They are copied to the server, never run
on a developer machine.

| File | Installed as | Does |
| --- | --- | --- |
| `install-a3.sh` | run once by root | P0A step A3: users (`pharmaplex`, `ppx-deploy`, `ppx-backup`), `/opt/pharmaplex` and `/srv/pharmaplex` folders, logs, the wrappers below and the sudo rules |
| `ppx` | `/opt/pharmaplex/bin/ppx` | Docker for the PharmaPlex compose projects only (`ppx-prod`, `ppx-staging`, `ppx-monitoring`) |
| `ppx-nginx` | `/opt/pharmaplex/bin/ppx-nginx` | Installs, tests, rolls back or disables PharmaPlex's own nginx files; never reloads after a failed `nginx -t` |
| `ppx-guard` | `/opt/pharmaplex/bin/ppx-guard` | Checks soulharb, vms and estatium against their baseline |

The read-only audit (`../p0a-audit.sh`) is run before any of these.
