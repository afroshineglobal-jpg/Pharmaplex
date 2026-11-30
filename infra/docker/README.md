# infra/docker

| File              | Used by                                             | Holds                                                                                     |
| ----------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `compose.dev.yml` | `pnpm dev:setup`, `dev:up`, `dev:down`, `dev:reset` | Local PostgreSQL 18, Redis 7 (noeviction), Mailpit and MinIO (optional `storage` profile) |

The app images are built from each app's own `Dockerfile` (`apps/api`,
`apps/web`, `apps/portal`). The staging and production compose files and the
gateway arrive with P0A (infrastructure provisioning).

**MinIO note.** MinIO Inc. stopped publishing community images in October
2025 and archived the project in 2026. The dev stack uses Chainguard's free,
maintained build (`cgr.dev/chainguard/minio`). Which image or S3-compatible
store production uses is a P0A decision for the owner; no code depends on it yet.
