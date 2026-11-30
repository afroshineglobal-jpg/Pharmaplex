import { eventEnvelopeSchema } from '@pharmaplex/contracts';
import { type Job, Worker } from 'bullmq';
import type { Logger } from 'pino';
import type { Database } from '../db/database';
import type { SubscriberRegistry } from '../events/subscribers';
import type { Queues } from '../queues/queues';
import type { EventJob } from '../relay/outbox-relay';

export type EventOutcome = 'handled' | 'duplicate';

/**
 * Runs one subscriber for one event. The inbox row and the subscriber's work
 * share one transaction for the event's tenant: a repeat is skipped, a
 * failure rolls both back and BullMQ retries.
 */
export async function handleEventJob(
  data: EventJob,
  deps: { db: Database; registry: SubscriberRegistry },
): Promise<EventOutcome> {
  const subscriber = deps.registry.get(data.subscriber);
  if (!subscriber) throw new Error(`No subscriber named "${data.subscriber}"`);
  const envelope = eventEnvelopeSchema.parse(data.envelope);

  return deps.db.asTenant(
    envelope.tenantId,
    async (client) => {
      const inserted = await client.query(
        `INSERT INTO integration.inbox (consumer, event_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [subscriber.name, envelope.eventId],
      );
      if (inserted.rowCount === 0) return 'duplicate';
      await subscriber.handle(envelope, client);
      return 'handled';
    },
    envelope.actor,
  );
}

/** The BullMQ worker for the events queue, plus dead-lettering of jobs that used every retry. */
export class EventsProcessor {
  private worker: Worker<EventJob, EventOutcome> | null = null;

  constructor(
    private readonly db: Database,
    private readonly queues: Queues,
    private readonly registry: SubscriberRegistry,
    private readonly logger: Logger,
    private readonly concurrency: number,
  ) {}

  start(): void {
    this.worker = new Worker<EventJob, EventOutcome>(
      'events',
      async (job: Job<EventJob>) => {
        const started = performance.now();
        const outcome = await handleEventJob(job.data, { db: this.db, registry: this.registry });
        this.logger.info(
          {
            subscriber: job.data.subscriber,
            event: job.name,
            eventId: job.data.envelope.eventId,
            tenantId: job.data.envelope.tenantId,
            correlationId: job.data.envelope.correlationId,
            attempt: job.attemptsMade + 1,
            outcome,
            ms: Math.round(performance.now() - started),
          },
          'event',
        );
        return outcome;
      },
      { connection: this.queues.connection, prefix: this.queues.prefix, concurrency: this.concurrency },
    );

    this.worker.on('failed', (job, err) => {
      if (!job) return;
      const final = job.attemptsMade >= (job.opts.attempts ?? 1);
      this.logger[final ? 'error' : 'warn'](
        { subscriber: job.data.subscriber, eventId: job.data.envelope.eventId, attempt: job.attemptsMade, final, err },
        final ? 'event handling failed for good; moved to events-dead' : 'event handling failed; will retry',
      );
      if (final) {
        void this.queues.eventsDead
          .add(job.name, { ...job.data, error: err.message, failedAt: new Date().toISOString() }, { jobId: job.id })
          .catch((e: unknown) => this.logger.error({ err: e }, 'could not write to events-dead'));
      }
    });
    this.worker.on('error', (err) => this.logger.error({ err }, 'events worker error'));
  }

  async stop(): Promise<void> {
    await this.worker?.close();
    this.worker = null;
  }
}
