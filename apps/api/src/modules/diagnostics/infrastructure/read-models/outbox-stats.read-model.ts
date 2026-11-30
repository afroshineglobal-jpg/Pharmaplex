import { Injectable } from '@nestjs/common';
import type { OutboxStats } from '@pharmaplex/contracts';
import { TenantDb } from '../../../../platform/db/tenant-db';

/** Reads the current tenant's outbox (row-level security limits it to that tenant). */
@Injectable()
export class OutboxStatsReadModel {
  constructor(private readonly db: TenantDb) {}

  async forCurrentTenant(): Promise<OutboxStats> {
    const tx = this.db.tx();
    const [unpublished, oldest, pings] = await Promise.all([
      tx.outboxEvent.count({ where: { publishedAt: null } }),
      tx.outboxEvent.findFirst({
        where: { publishedAt: null },
        orderBy: { occurredAt: 'asc' },
        select: { occurredAt: true },
      }),
      tx.outboxEvent.findMany({
        where: { eventType: 'diagnostics.PingRecorded' },
        orderBy: { occurredAt: 'desc' },
        take: 5,
        select: { id: true, payload: true, occurredAt: true },
      }),
    ]);
    return {
      unpublished,
      oldestUnpublishedAt: oldest?.occurredAt.toISOString() ?? null,
      recentPings: pings.map((p) => ({
        eventId: p.id,
        note: ((p.payload as { data?: { note?: string | null } }).data?.note ?? null) as string | null,
        occurredAt: p.occurredAt.toISOString(),
      })),
    };
  }
}
