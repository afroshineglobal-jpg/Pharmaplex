# @pharmaplex/db

The single home of the database: Prisma schema (one file per Postgres schema),
migrations, hand-written SQL (RLS policies, triggers, partitions), seeds and the
`withTenant()` / `withSystem()` transaction helpers.

The API, the worker, seeds and CI all use this one package, so there is one
generated client and one migration history.

Until P0 moves them here, the schema and migrations still live in
`apps/api/prisma`. They move in one commit, without changing any table.
