# 0004. Events leave only through the transactional outbox, delivered by BullMQ

- Status: Accepted
- Date: 2026-11-29
- Frozen documents affected: Implementation architecture, sections 7 and 8

## Context

Events must never be lost, and never be sent for a change that rolled back.

## Decision

Command handlers write outbox rows in the same transaction as the business
change. The outbox relay in the worker reads committed rows and adds one BullMQ
job per subscriber (job id `{eventId}:{subscriber}`). Handlers are idempotent.
No new dedupe table is added.

## Consequences

Delivery is at least once and effectively once per subscriber. Redis must run
with `noeviction`. Handlers must be written to tolerate a repeat.
