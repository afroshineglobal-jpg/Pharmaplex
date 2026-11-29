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
The other demo users are `pharmacist@`, `pharmacist.lekki@`, `store@`, `cashier@`, `cashier.lekki@` and `investor@` on the same domain.

The demo catalogue has 164 products. Brand names are used for realism only;
NAFDAC numbers (prefixed `DEMO-`), barcodes and prices are made up.

## Customers, prescriptions, points and discount codes (M4b)

- **Customers** are known by phone number across the chain (`0803 123 4567` and `+234 803 123 4567` are the same person).
  At the till, type the number: a first-timer signs up with a name; a regular's points and history open on demand.
- **Prescription-only** products (`products.prescription_only`) can't be sold until a pharmacist checks a prescription:
  a photo or PDF (up to 10 MB, stored in PostgreSQL under row-level security, viewable only by pharmacists and the owner),
  or a written reason to sell without one, for today only. At a cashier's till the pharmacist confirms with their password.
  A prescription can cover repeat sales for up to a year.
- **Loyalty points**: by default 1 point per ₦100 paid, 1 point = ₦1 off, at least 500 points at a time. The owner sets
  the rules, including whether prescription-only items earn points and take codes. Points sit in an append-only ledger.
- **Discount codes**: percent or naira off, with dates, minimum spend, branch and product limits, and total or
  per-customer use limits. Add them one by one or by CSV upload; print or share each as a QR code. A scanner reads the QR
  into the till's search box; tablets can also scan with the camera.
- **Offline**: the till still takes customers, adds points, and accepts codes with no use limit. A pharmacist signed in at
  the till can check prescriptions offline; the photo is sent before the sale when the connection returns. Spending
  points and limited codes need the internet.

Demo customers use the made-up range `0700 000 0101` to `0700 000 0112`. Funmilayo Adebayo (`0700 000 0101`) has points
and a prescription on file. Demo codes: `WELCOME10`, `SAVE500`, `MALARIA15`, `LEKKI1000`, `XMAS2026`.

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
