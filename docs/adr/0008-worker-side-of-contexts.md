# 0008. The worker side of each bounded context lives in apps/worker/src/contexts

- Status: Accepted
- Date: 2026-11-30
- Frozen documents affected: none changed. Records how sections 2 and 4 of the implementation architecture are applied.

## Context

The implementation architecture gives every context an API module and a
worker module (`XModule`, `XWorkerModule`) that share the context's code. It
also forbids one app from importing another, and the context modules live in
`apps/api/src/modules`.

## Decision

- What both sides need is shared through packages: rules and aggregates in
  `@pharmaplex/domain`, schemas and event payloads in `@pharmaplex/contracts`,
  the database in `@pharmaplex/db`, infrastructure in `@pharmaplex/platform`.
- The worker side of a context (its event subscribers, and later its
  repeatable jobs) lives in `apps/worker/src/contexts/<context>/` and is
  listed once in `apps/worker/src/contexts/index.ts`.
- The API side stays in `apps/api/src/modules/<context>/`.

## Consequences

The no-app-to-app rule holds and lint keeps enforcing it. A context's code is
in two folders, one per process, joined by the shared packages; the module
README in each app says so.
