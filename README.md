# PharmaPlex

Smart pharmacy ERP for pharmacy chains, starting in Nigeria. This repo holds the MVP demo build.

- Plan: [PharmaPlex MVP demo plan](https://claude.ai/artifact/7bzPboC2FLFFYCgnKiULbC)
- Architecture: [docs/](docs/) and the architecture doc

## What is here (milestone M0)

| Path | What it is |
| --- | --- |
| `apps/api` | NestJS 11 API on Fastify, Prisma 7, PostgreSQL row-level security, JWT sign-in |
| `apps/web` | React 19 + Vite + Tailwind back office (sign-in and dashboard) |
| `packages/domain` | Shared rules: money in kobo, FEFO batch picking, roles |
| `packages/contracts` | Zod schemas shared by API and web |
| `docker-compose.yml` | Postgres 18, Redis 7, API and web, memory-capped, ports on 127.0.0.1 only |

## Run it with Docker

```sh
cp .env.example .env      # then change every secret
docker compose up -d --build
```

Open http://127.0.0.1:4101 and sign in to organisation `demo-pharmacy` as
`owner@demo.pharmaplex.ng` with the `DEMO_PASSWORD` from `.env` (default `Demo@2026!`).
The other demo users are `pharmacist@`, `store@` and `cashier@` on the same domain.

The demo catalogue has 164 products. Brand names are used for realism only;
NAFDAC numbers (prefixed `DEMO-`), barcodes and prices are made up.

## Develop without Docker

Needs Node 22+, pnpm 10 and a PostgreSQL 16+ server.

```sh
pnpm install
pnpm --filter "./packages/*" build
export DATABASE_URL=postgresql://pharmaplex:pharmaplex@localhost:5432/pharmaplex
pnpm db:migrate
pnpm test                 # API tests need DATABASE_URL
pnpm dev:api              # http://localhost:3000/api
pnpm dev:web              # http://localhost:5173
```

## Tenant isolation

Every tenant table has a PostgreSQL row-level security policy on `tenant_id`.
The API reaches tenant data only through `PrismaService.withTenant()`, which
switches the connection to the `pharmaplex_app` role and sets `app.tenant_id`
for that transaction. Without it, no tenant rows are visible.
