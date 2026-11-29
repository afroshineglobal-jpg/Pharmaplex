import type { EventEnvelope } from '@pharmaplex/contracts';
import { Client } from 'pg';
import type { Logger } from 'pino';
import type { Database } from '../db/database';
import type { SubscriberRegistry } from '../events/subscribers';
import type { Queues } from '../queues/queues';

/** Channel the API notifies on commit (apps/api/src/platform/events/outbox.ts). */
export const OUTBOX_CHANNEL = 'ppx_outbox';

interface OutboxRow {
  id: string;
  tenant_id: string;
  aggregate_type: string;
  aggregate_id: string;
  aggregate_version: number;
  event_type: string;
  payload: {
    data?: Record<string, unknown>;
    meta?: {
      version?: number;
      actor?: string;
      locationId?: string | null;
      correlationId?: string;
      causationId?: string | null;
    };
  };
  occurred_at: Date;
}

/** Job data on the events queue: one subscriber, one event. */
export interface EventJob {
  subscriber: string;
  envelope: EventEnvelope;
}

/** BullMQ job ids may not contain ":", so the id is "<eventId>__<subscriber>". */
export const eventJobId = (eventId: string, subscriber: string) => `${eventId}__${subscriber}`;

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

/**
 * Moves committed events from integration.outbox to the events queue
 * (implementation architecture, section 7):
 *
 * 1. Woken by NOTIFY ppx_outbox (sent on commit), with a poll as a fallback.
 * 2. Claims unpublished rows with FOR UPDATE SKIP LOCKED, so two worker
 *    replicas never take the same row.
 * 3. Adds one job per subscriber, with a job id that makes a retry harmless.
 * 4. Marks the rows published in the same transaction.
 *
 * If adding jobs fails, the transaction rolls back and the rows are retried.
 */
export class OutboxRelay {
  private listener: Client | null = null;
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private stopped = true;

  constructor(
    private readonly db: Database,
    private readonly queues: Queues,
    private readonly registry: SubscriberRegistry,
    private readonly logger: Logger,
    private readonly opts: { databaseUrl: string; batchSize: number; pollMs: number },
  ) {}

  async start(): Promise<void> {
    this.stopped = false;
    this.listener = new Client({
      connectionString: this.opts.databaseUrl,
      application_name: 'pharmaplex-relay-listen',
    });
    this.listener.on('notification', () => this.wake());
    this.listener.on('error', (err) =>
      this.logger.error({ err }, 'relay listener connection failed; polling continues'),
    );
    await this.listener.connect();
    await this.listener.query(`LISTEN ${OUTBOX_CHANNEL}`);
    this.timer = setInterval(() => this.wake(), this.opts.pollMs);
    this.wake();
    this.logger.info({ pollMs: this.opts.pollMs, batchSize: this.opts.batchSize }, 'outbox relay started');
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running;
    await this.listener?.end().catch(() => undefined);
    this.listener = null;
  }

  /** Publishes everything unpublished now. Used by tests and on start. */
  async drain(): Promise<number> {
    let total = 0;
    for (;;) {
      const published = await this.publishBatch();
      total += published;
      if (published < this.opts.batchSize) return total;
    }
  }

  /** Runs at most one drain at a time; a wake during a drain triggers one more. */
  private wake(): void {
    if (this.stopped) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = this.drain()
      .then((n) => {
        if (n > 0) this.logger.debug({ published: n }, 'outbox events published');
      })
      .catch((err) => this.logger.error({ err }, 'outbox relay round failed; will retry'))
      .finally(() => {
        this.running = null;
        if (this.again && !this.stopped) {
          this.again = false;
          this.wake();
        }
      });
  }

  private publishBatch(): Promise<number> {
    return this.db.asRelay(async (client) => {
      const { rows } = await client.query<OutboxRow>(
        `SELECT id, tenant_id, aggregate_type, aggregate_id, aggregate_version, event_type, payload, occurred_at
           FROM integration.outbox
          WHERE published_at IS NULL
          ORDER BY occurred_at, id
          LIMIT $1
          FOR UPDATE SKIP LOCKED`,
        [this.opts.batchSize],
      );
      if (rows.length === 0) return 0;

      const jobs = rows.flatMap((row) => {
        const envelope = toEnvelope(row);
        return this.registry.for(row.event_type).map((s) => ({
          name: row.event_type,
          data: { subscriber: s.name, envelope } satisfies EventJob,
          opts: { jobId: eventJobId(row.id, s.name) },
        }));
      });
      if (jobs.length > 0) await this.queues.events.addBulk(jobs);

      await client.query(
        `UPDATE integration.outbox
            SET published_at = now(), attempts = attempts + 1
          WHERE id = ANY($1::uuid[]) AND published_at IS NULL`,
        [rows.map((r) => r.id)],
      );
      return rows.length;
    });
  }
}
