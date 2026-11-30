# infra/nginx

PharmaPlex's files for the **host** nginx on the shared VPS (P0A design,
section 8). They are installed only with `ppx-nginx install <folder>`, which
saves the current files, runs `nginx -t`, and restores them without reloading
if the test fails. Every global name starts with `ppx_`.

| Folder          | Holds                                                                                                                         | When                                               |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `staging-http/` | `pharmaplex-staging.conf` on port 80 only (for the certificate check) and `pharmaplex-global.conf`                            | P0A step A5, before the staging certificate exists |
| `staging/`      | the full `pharmaplex-staging.conf` (HTTPS, everything to the staging gateway on 127.0.0.1:18180) and `pharmaplex-global.conf` | P0A step A6                                        |

The production files (`pharmaplex-portal.conf`, `pharmaplex-admin.conf`,
`pharmaplex-api.conf`) come with step A9. HTTP/2 is not switched on: on nginx
1.24 it changes the listen options the other sites share.
