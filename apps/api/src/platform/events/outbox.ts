import { Injectable } from '@nestjs/common';
import type { DomainEvent } from '@pharmaplex/domain';
import type { Prisma } from '../../generated/prisma/client';
import { RequestContext } from '../context/request-context';
import { TenantDb } from '../db/tenant-db';
import { uuidv7 } from '../ids';

/** Channel the worker's outbox relay listens on; NOTIFY is delivered only on commit. */
export const OUTBOX_CHANNEL = 'ppx_outbox';

/**
 * What is stored in integration.outbox.payload: the event's own data plus the
 * envelope fields the table has no column for (implementation architecture,
 * section 7). The relay rebuilds the full envelope from the row and this.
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

/**
 * Writes domain events to integration.outbox inside the current tenant
 * transaction, so an event exists exactly when its change commits.
 * Nothing is published from memory.
 */
@Injectable()
export class Outbox {
  constructor(private readonly db: TenantDb) {}

  /** Adds the events to the outbox; returns their ids in order. */
  async add(events: readonly DomainEvent[], opts: { causationId?: string } = {}): Promise<string[]> {
    if (events.length === 0) return [];
    const ctx = RequestContext.requireTenant();
    const tx = this.db.tx();
    const rows = events.map((e) => ({
      id: uuidv7(),
      tenantId: ctx.tenantId,
      aggregateType: e.aggregateType,
      aggregateId: e.aggregateId,
      aggregateVersion: e.aggregateVersion,
      eventType: e.type,
      payload: {
        data: e.payload,
        meta: {
          version: e.version,
          actor: ctx.userId,
          locationId: ctx.locationId,
          correlationId: ctx.requestId,
          causationId: opts.causationId ?? null,
        },
      } satisfies OutboxPayload as unknown as Prisma.InputJsonValue,
    }));
    await tx.outboxEvent.createMany({ data: rows });
    await tx.$executeRawUnsafe(`SELECT pg_notify('${OUTBOX_CHANNEL}', '')`);
    return rows.map((r) => r.id);
  }
}
