import { type Job, Worker } from 'bullmq';
import type { Logger } from 'pino';
import type { Database } from '../db/database';
import type { Queues } from '@pharmaplex/platform';
import { maintainOutboxPartitions } from './outbox-partitions';

/**
 * Repeatable jobs (implementation architecture, section 8). Each entry is a
 * job name on the maintenance queue and its cron pattern (UTC). Phases add
 * their own: daily controlled-drug counts, reconciliation, expiry sweeps.
 */
export const SCHEDULES = [
  { name: 'outbox-partitions', pattern: '7 * * * *', description: 'hourly, at minute 7' },
] as const;

/** Runs the maintenance queue's jobs and registers their schedules. */
export class Maintenance {
  private worker: Worker | null = null;

  constructor(
    private readonly db: Database,
    private readonly queues: Queues,
    private readonly logger: Logger,
  ) {}

  async start(opts: { schedulers: boolean }): Promise<void> {
    this.worker = new Worker(
      'maintenance',
      async (job: Job) => {
        switch (job.name) {
          case 'outbox-partitions':
            return maintainOutboxPartitions(this.db, this.logger);
          default:
            throw new Error(`Unknown maintenance job "${job.name}"`);
        }
      },
      { connection: this.queues.connection, prefix: this.queues.prefix, concurrency: 1 },
    );
    this.worker.on('failed', (job, err) => this.logger.error({ job: job?.name, err }, 'maintenance job failed'));

    if (opts.schedulers) {
      for (const s of SCHEDULES) {
        await this.queues.maintenance.upsertJobScheduler(s.name, { pattern: s.pattern, tz: 'UTC' }, { name: s.name });
      }
      // Run once now too, so partitions exist before the first hour passes.
      await this.queues.maintenance.add('outbox-partitions', {}, { jobId: `outbox-partitions__start-${Date.now()}` });
      this.logger.info({ schedules: SCHEDULES.map((s) => `${s.name} (${s.description})`) }, 'schedules registered');
    }
  }

  async stop(): Promise<void> {
    await this.worker?.close();
    this.worker = null;
  }
}
