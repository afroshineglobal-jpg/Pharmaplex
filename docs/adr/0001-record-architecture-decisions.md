# 0001. Record architecture decisions

- Status: Accepted
- Date: 2026-11-29
- Frozen documents affected: none

## Context

The architecture, database, extensions, implementation and P0A infrastructure
designs are approved and frozen. During implementation, small decisions will
come up that the documents do not spell out, and they need to be kept with the
code.

## Decision

Keep short decision records in `docs/adr`. Any change that bends a frozen
document needs a record and the owner's approval before it is merged.

## Consequences

Reviewers can check a pull request against a written decision. The frozen
documents stay unchanged; the records explain how they were applied.
