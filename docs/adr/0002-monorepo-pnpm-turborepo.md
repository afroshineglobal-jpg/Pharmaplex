# 0002. One monorepo with pnpm workspaces and Turborepo

- Status: Accepted
- Date: 2026-11-29
- Frozen documents affected: Implementation architecture, section 1

## Context

The API, worker, admin app, portal and shared packages change together (a new
endpoint touches contracts, API and web in one pull request).

## Decision

Keep one repository with pnpm workspaces (`apps/*`, `packages/*`) and use
Turborepo for task ordering and caching. One lockfile, one TypeScript base
config, one lint config. Dependency direction between packages is enforced by
lint rules in CI.

## Consequences

A change across layers is one pull request. CI only rebuilds what changed.
The dependency rules must be kept strict so the packages do not grow into each
other.
