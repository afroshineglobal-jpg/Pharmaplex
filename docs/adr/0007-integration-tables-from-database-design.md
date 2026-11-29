# 0007. Outbox, inbox and idempotency use the integration tables of the database design

- Status: Accepted
- Date: 2026-11-30
- Frozen documents affected: none changed. Records which document wins where two frozen documents differ.

## Context

The approved enterprise database architecture defines `integration.outbox`
(partitioned by day), `integration.inbox` (one row per consumer and event) and
`integration.idempotency_keys`. The later implementation architecture
describes the outbox as partitioned by month, keeps idempotency keys in Redis
and says no dedupe table is added (also repeated in ADR 0004).

## Decision

The database design is the source of truth for tables. P0 step 5b creates the
three tables exactly as that design defines them:

- the outbox is partitioned by day (with a default partition until the
  worker's maintenance job creates daily ones);
- command idempotency is stored in `integration.idempotency_keys`, in the same
  transaction as the command, not in Redis;
- subscribers record handled events in `integration.inbox` (used from step 6),
  in addition to the BullMQ job id.

Redis keeps the jobs, sessions, rate limits and caches the implementation
architecture gives it.

## Consequences

A retried command is safe even if Redis is lost. The outbox table stays small
because whole daily partitions are dropped once published. ADR 0004's "no new
dedupe table" is replaced by this record.
