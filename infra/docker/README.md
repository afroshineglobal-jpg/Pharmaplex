# infra/docker

| File                  | Used by                                             | Holds                                                                                                                                                                      |
| --------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compose.staging.yml` | `sudo ppx staging ...` on the VPS                   | Staging: PostgreSQL, Redis, migrate (one-shot), API, worker, gateway on 127.0.0.1:18180, MinIO (`storage` profile); about 0.9 GB of limits                                 |
| `gateway/`            | CI image `pharmaplex-gateway`                       | nginx serving the admin app and storefront and passing `/api` to the API; `PPX_GATEWAY_MODE=production` (one host per app) or `staging` (one host: `/`, `/shop/`, `/api/`) |
| `compose.dev.yml`     | `pnpm dev:setup`, `dev:up`, `dev:down`, `dev:reset` | Local PostgreSQL 18, Redis 7 (noeviction), Mailpit and MinIO (optional `storage` profile)                                                                                  |

The app images are built from each app's own `Dockerfile` (`apps/api`,
`apps/worker`, `apps/web`, `apps/portal`) and `gateway/Dockerfile`; CI publishes
`pharmaplex-api`, `-worker`, `-web` and `-gateway` to GHCR on every push to `main`.

**MinIO note.** MinIO Inc. stopped publishing community images in October
2025 and archived the project in 2026. The dev stack uses Chainguard's free,
maintained build (`cgr.dev/chainguard/minio`). Which image or S3-compatible
store production uses is a P0A decision for the owner; no code depends on it yet.
