# PharmaPlex

Smart pharmacy ERP for pharmacy chains, starting in Nigeria. This repo holds the MVP demo build.

- Plan: [PharmaPlex MVP demo plan](https://claude.ai/artifact/7bzPboC2FLFFYCgnKiULbC)
- Architecture: [docs/](docs/) and the architecture doc

## What is here (milestone M0)

| Path                 | What it is                                                                     |
| -------------------- | ------------------------------------------------------------------------------ |
| `apps/api`           | NestJS 11 API on Fastify, Prisma 7, PostgreSQL row-level security, JWT sign-in |
| `apps/web`           | React 19 + Vite + Tailwind back office (sign-in and dashboard)                 |
| `packages/domain`    | Shared rules: money in kobo, FEFO batch picking, roles                         |
| `packages/contracts` | Zod schemas shared by API and web                                              |
| `docker-compose.yml` | Postgres 18, Redis 7, API and web, memory-capped, ports on 127.0.0.1 only      |

## Repository layout (P0)

| Path                  | What it is                                                     | Status          |
| --------------------- | -------------------------------------------------------------- | --------------- |
| `apps/api`            | NestJS API (HTTP and Socket.IO)                                | running         |
| `apps/web`            | React back office and POS till (admin app)                     | running         |
| `apps/worker`         | NestJS background worker: outbox relay, BullMQ jobs, schedules | running         |
| `apps/portal`         | React storefront for customers and B2B buyers                  | running         |
| `packages/domain`     | Pure business rules shared with the offline till               | running         |
| `packages/contracts`  | Zod schemas, DTOs, event payloads, error codes                 | running         |
| `packages/db`         | Prisma schema, migrations, RLS SQL, seeds, `withTenant()`      | running         |
| `packages/platform`   | Shared NestJS infrastructure (CQRS, outbox, queues, storage)   | running         |
| `packages/ui`         | Shadcn components and composites                               | running         |
| `packages/api-client` | Typed client and TanStack Query hooks                          | running         |
| `packages/config`     | TypeScript, ESLint, Prettier and Vitest presets                | P0              |
| `infra/`              | Docker, Nginx templates and server scripts                     | P0 step 10, P0A |
| `deploy/vps`, `ops/`  | Current server scripts, kept until P0A replaces them           | running         |
| `docs/adr`            | Architecture decision records                                  |                 |

Folders marked with a P0 step hold only a README until that step fills them.

## Everyday commands

Run from the repo root. Turborepo runs each task in every package in
dependency order (shared packages first) and skips work whose inputs have not
changed since the last run.

| Command                                            | Does                                                                        |
| -------------------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm build`                                       | Build every package and app                                                 |
| `pnpm typecheck`                                   | Type-check everything                                                       |
| `pnpm test`                                        | Run all tests (API tests need `DATABASE_URL`; they are never cached)        |
| `pnpm lint`                                        | ESLint, including the package boundary rules                                |
| `pnpm format`                                      | Format with Prettier                                                        |
| `pnpm deps:check`                                  | Check every package uses the shared versions (`catalog:`) and `workspace:*` |
| `pnpm dev`                                         | Start every app that has a `dev` script                                     |
| `pnpm dev:api` / `pnpm dev:web`                    | Start one app (shared packages are built first)                             |
| `pnpm dev:worker`                                  | Start the worker (needs `DATABASE_URL` and `REDIS_URL`)                     |
| `pnpm dev:portal`                                  | Start the storefront on port 5174                                           |
| `pnpm turbo run build --filter=@pharmaplex/web...` | Build one app and what it depends on                                        |

Set `TURBO_TELEMETRY_DISABLED=1` in your shell profile to turn off Turborepo's
anonymous usage reporting.

## Dependencies

Shared third-party versions are set once, in the `catalog` block of
`pnpm-workspace.yaml`; packages declare them as `"catalog:"`. Our own packages
are declared as `"workspace:*"`.

pnpm rewrites `pnpm-workspace.yaml` (sorted, without comments) whenever it adds a
dependency, so notes about it live here rather than in the file. Prisma Studio, a
development tool, brings its own copy of React into `apps/api`; it never reaches a
bundle and is left alone.

| Task                        | How                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Add a shared dependency     | Add it to the catalog, then `pnpm --filter @pharmaplex/<pkg> add <name>` (it picks `catalog:` automatically) |
| Add a one-off dependency    | `pnpm --filter @pharmaplex/<pkg> add <name>`                                                                 |
| Upgrade a shared dependency | Change the version in the catalog, `pnpm install`, commit both files                                         |
| Use a workspace package     | `pnpm --filter @pharmaplex/<pkg> add @pharmaplex/<other>@workspace:*`                                        |

## Run the demo stack with Docker

The whole app in containers, as the current server runs it (for local
development use the section below instead).

```sh
cp .env.example .env      # then change every secret
docker compose up -d --build
```

Open http://127.0.0.1:4101 and sign in to organisation `demo-pharmacy` as
`owner@demo.pharmaplex.ng` with the `DEMO_PASSWORD` from `.env` (default `Demo@2026!`).
The other demo users are `pharmacist@`, `pharmacist.lekki@`, `store@`, `cashier@`, `cashier.lekki@` and `investor@` on the same domain.

The demo catalogue has 164 products. Brand names are used for realism only;
NAFDAC numbers (prefixed `DEMO-`), barcodes and prices are made up.

## Customers, prescriptions, points and discount codes (M4b)

- **Customers** are known by phone number across the chain (`0803 123 4567` and `+234 803 123 4567` are the same person).
  At the till, type the number: a first-timer signs up with a name; a regular's points and history open on demand.
- **Prescription-only** products (`products.prescription_only`) show a warning at the till asking for the prescription.
  Whoever serves the customer uploads a photo or PDF (up to 10 MB, stored in PostgreSQL under row-level security), kept
  on file for repeat sales for up to a year. The cashier can also sell without one, with an optional reason; the sale
  and the customer's history then show "prescription bypassed" with the cashier's name.
- Owner, pharmacists and cashiers see customers, their buying history and prescription images; the storekeeper and
  investor seat don't. Cashiers register new customers from the till (**+ New**) or the Customers page.
- **Loyalty points**: by default 1 point per ₦100 paid, 1 point = ₦1 off, at least 500 points at a time. The owner sets
  the rules, including whether prescription-only items earn points and take codes. Points sit in an append-only ledger.
- **Discount codes**: percent or naira off, with dates, minimum spend, branch and product limits, and total or
  per-customer use limits. Add them one by one or by CSV upload; print or share each as a QR code. A scanner reads the QR
  into the till's search box; tablets can also scan with the camera.
- **Offline**: the till still takes customers, adds points, and accepts codes with no use limit. Anyone at
  the till can upload prescriptions offline; the photo is sent before the sale when the connection returns. Spending
  points and limited codes need the internet.

Demo customers use the made-up range `0700 000 0101` to `0700 000 0112`. Funmilayo Adebayo (`0700 000 0101`) has points
and a prescription on file. Demo codes: `WELCOME10`, `SAVE500`, `MALARIA15`, `LEKKI1000`, `XMAS2026`.

## Adding products and stock

On the **Stock** page (owner, pharmacists, storekeeper):

- **Add stock**: find a product, then enter the batch number, expiry date and quantity.
- **Add product**: a new product in the catalogue; saving opens it to receive its first stock.
- **Import spreadsheet**: products and opening stock from an .xlsx or .csv file. Download the template from the
  page; one row per batch per location. Every row is checked first and nothing is imported if any row has a problem.

**Product information**: hover over a product on the till or the Stock list (or tap its **i** on a tablet) to see its
manufacturer, major salts (from the generic name), general characteristics, major uses, and other products with the same
salts that are in stock, from any manufacturer. On the till, tapping one of those adds it to the sale. Edit the text on
the product's page (**About this product → Edit description**), or fill the `description` and `uses` columns in the import.
The demo products come with general reference text.

Stock bought from a supplier should come in through **Purchase orders → Receive goods**, so the delivery is matched to the order.

## Local development

Needs Node 22+, pnpm 10 and Docker (Docker Desktop on Windows and macOS). Only
PostgreSQL, Redis, Mailpit and MinIO run in Docker (`infra/docker/compose.dev.yml`,
ports on 127.0.0.1 and off the usual numbers); the apps run on your machine and
reload when you save.

```sh
pnpm install
pnpm dev:setup     # first time: .env.dev, Docker services, build, migrations, demo data
pnpm dev           # API :3000, worker :3001, admin :5173, storefront :5174
```

| Command                         | Does                                                                                                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm dev:setup`                | Creates `.env.dev` from `.env.dev.example`, starts the services, builds, migrates and loads the demo |
| `pnpm dev`                      | Runs the API, worker, admin app and storefront together with live reload                             |
| `pnpm dev:up` / `pnpm dev:down` | Start or stop the Docker services (data is kept)                                                     |
| `pnpm dev:reset`                | Delete the local data and run setup again                                                            |
| `pnpm dev:status`               | Show the services and every local address                                                            |
| `pnpm test:local`               | Run every test against the local services                                                            |

Sign in at http://localhost:5173 to organisation `demo-pharmacy` as
`owner@demo.pharmaplex.ng`, password `Demo@2026!`. Emails the apps send appear
at http://localhost:8025. To use your own PostgreSQL and Redis instead of
Docker, set `DEV_USE_OWN_SERVICES=true` and the two URLs in `.env.dev`.

## Tenant isolation

Every tenant table has a PostgreSQL row-level security policy on `tenant_id`.
The API reaches tenant data only through `PrismaService.withTenant()`, which
switches the connection to the `pharmaplex_app` role and sets `app.tenant_id`
for that transaction. Without it, no tenant rows are visible.
