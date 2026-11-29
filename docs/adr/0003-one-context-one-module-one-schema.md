# 0003. One bounded context = one module = one Postgres schema

- Status: Accepted
- Date: 2026-11-29
- Frozen documents affected: Implementation architecture, section 4

## Context

The approved design has many bounded contexts with their own schemas
(`party`, `ordering`, `import`, `cd` and others).

## Decision

Each context is one backend module under `apps/api/src/modules/<context>` with
the same layout (`public/`, `domain/`, `application/`, `infrastructure/`,
`http/`). A module's repositories touch only its own schema. Other modules may
import only its `public/` folder. Synchronous checks between contexts (gates)
go through that public service inside the caller's transaction.

## Consequences

Contexts can be built and tested on their own. Cross-context reads need a
public method or a projection, never a direct table read.
