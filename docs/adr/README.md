# Architecture decision records

One file per decision, numbered, never rewritten. A later decision that changes
an earlier one gets a new number and marks the old one _Superseded by NNNN_.

The frozen design documents are the source of truth. These records capture the
decisions in a form that lives with the code.

| No.                                                     | Decision                                                                        | Status   |
| ------------------------------------------------------- | ------------------------------------------------------------------------------- | -------- |
| [0001](0001-record-architecture-decisions.md)           | Record architecture decisions                                                   | Accepted |
| [0002](0002-monorepo-pnpm-turborepo.md)                 | One monorepo with pnpm workspaces and Turborepo                                 | Accepted |
| [0003](0003-one-context-one-module-one-schema.md)       | One bounded context = one module = one Postgres schema                          | Accepted |
| [0004](0004-outbox-and-bullmq.md)                       | Events leave only through the transactional outbox, delivered by BullMQ         | Accepted |
| [0005](0005-shared-vps-host-nginx-edge.md)              | On the shared VPS, the host Nginx is the only public edge                       | Accepted |
| [0006](0006-incremental-restructure.md)                 | Restructure the existing code incrementally, not in one rewrite                 | Accepted |
| [0007](0007-integration-tables-from-database-design.md) | Outbox, inbox and idempotency use the integration tables of the database design | Accepted |
| [0008](0008-worker-side-of-contexts.md)                 | The worker side of each bounded context lives in apps/worker/src/contexts       | Accepted |

New record: copy [0000-template.md](0000-template.md).
