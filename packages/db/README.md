# @pharmaplex/db

The single home of the database (implementation architecture, section 2):

| Path                    | Holds                                                                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `prisma/schema.prisma`  | The Prisma schema, one Postgres schema per bounded context (`@@schema`)                                                 |
| `prisma/migrations/`    | Every migration, including hand-written SQL for row-level security, roles, triggers and partitions                      |
| `src/generated/prisma/` | The generated client (not committed; `pnpm db:generate` or any build creates it)                                        |
| `src/tenant.ts`         | `applyTenantContext()`: the pharmaplex_app role plus app.tenant_id, app.user_id and app.location_id for one transaction |
| `src/client.ts`         | `createPrismaClient()` and the node-postgres driver adapter                                                             |

The API's `PrismaService` and `TenantDb`, the seeds and CI all use this
package, so there is one generated client and one migration history.

## Commands (from the repo root)

| Command                                                   | Does                                                  |
| --------------------------------------------------------- | ----------------------------------------------------- |
| `pnpm db:generate`                                        | Generate the Prisma client                            |
| `pnpm db:migrate`                                         | Apply pending migrations (`DATABASE_URL` must be set) |
| `pnpm --filter @pharmaplex/db exec prisma migrate status` | Show which migrations are applied                     |

New migrations are written as SQL in a new `prisma/migrations/<timestamp>_<name>/migration.sql`
with the matching change to `schema.prisma`, and every new table gets its RLS
policy in the same migration. The API image applies migrations at start-up
through `apps/api/prisma.config.ts`, which points into this package.
