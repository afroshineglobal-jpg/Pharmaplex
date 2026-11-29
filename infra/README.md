# infra

| Folder     | Holds                                                                                                      | Phase           |
| ---------- | ---------------------------------------------------------------------------------------------------------- | --------------- |
| `docker/`  | Dockerfiles per app, compose files for development, staging and production                                 | P0 step 10, P0A |
| `nginx/`   | Templates for the PharmaPlex vhost files on the shared host Nginx (`pharmaplex-*.conf`, `ppx_` names only) | P0A             |
| `scripts/` | Server wrappers: `ppx`, `ppx-deploy`, `ppx-nginx`, `ppx-backup`, `ppx-restore`, `ppx-guard`                | P0A             |

The current server scripts in `deploy/vps` and `ops/` keep working unchanged
until P0A replaces them. Nothing here changes the live server by itself.
