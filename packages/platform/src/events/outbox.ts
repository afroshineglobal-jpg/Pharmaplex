import type { EventEnvelope } from '@pharmaplex/contracts';

/**
 * Channel the API notifies inside each transaction that writes outbox rows;
 * PostgreSQL delivers it on commit, and the worker's relay wakes up.
 */
export const OUTBOX_CHANNEL = 'ppx_outbox';

/**
 * What is stored in integration.outbox.payload: the event's own data plus the
 * envelope fields the table has no column for (implementation architecture,
 * section 7).
 */
export interface OutboxPayload {
  data: object;
  meta: {
    version: number;
    actor: string;
    locationId: string | null;
    correlationId: string;
    causationId: string | null;
  };
}

/** An integration.outbox row as node-postgres returns it. */
export interface OutboxRow {
  id: string;
  tenant_id: string;
  aggregate_type: string;
  aggregate_id: string;
  aggregate_version: number;
  event_type: string;
  payload: { data?: Record<string, unknown>; meta?: Partial<OutboxPayload['meta']> };
  occurred_at: Date;
}

/** Job data on the events queue: one subscriber, one event. */
export interface EventJob {
  subscriber: string;
  envelope: EventEnvelope;
}

/** BullMQ job ids may not contain ":", so the id is "<eventId>__<subscriber>". */
export const eventJobId = (eventId: string, subscriber: string) => `${eventId}__${subscriber}`;

/** Rebuilds the full event envelope from an outbox row. */
export function toEnvelope(row: OutboxRow): EventEnvelope {
  const meta = row.payload.meta ?? {};
  return {
    eventId: row.id,
    type: row.event_type,
    version: meta.version ?? 1,
    tenantId: row.tenant_id,
    locationId: meta.locationId ?? null,
    aggregateType: row.aggregate_type,
    aggregateId: row.aggregate_id,
    aggregateVersion: row.aggregate_version,
    occurredAt: row.occurred_at.toISOString(),
    actor: meta.actor ?? 'system',
    correlationId: meta.correlationId ?? row.id,
    causationId: meta.causationId ?? null,
    payload: row.payload.data ?? {},
  };
}
