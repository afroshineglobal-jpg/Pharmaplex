import { Queue, type ConnectionOptions, type JobsOptions } from 'bullmq';

/**
 * Every queue the system uses (implementation architecture, section 8), with
 * its retry policy. Queues get processors in the phase that needs them; P0
 * runs `events` and `maintenance`.
 */
export const QUEUES = {
  events: { attempts: 8, backoffMs: 2_000 },
  notifications: { attempts: 5, backoffMs: 30_000 },
  payments: { attempts: 10, backoffMs: 10_000 },
  delivery: { attempts: 6, backoffMs: 10_000 },
  inventory: { attempts: 3, backoffMs: 5_000 },
  compliance: { attempts: 3, backoffMs: 60_000 },
  import: { attempts: 5, backoffMs: 30_000 },
  reports: { attempts: 2, backoffMs: 60_000 },
  files: { attempts: 3, backoffMs: 10_000 },
  maintenance: { attempts: 3, backoffMs: 60_000 },
} as const;

export type QueueName = keyof typeof QUEUES;

/** Failed jobs that used up their retries are copied here for inspection and replay. */
export const deadQueueName = (name: QueueName) => `${name}-dead`;

/** Default job options for a queue: retries with exponential back-off, bounded history. */
export function jobDefaults(name: QueueName): JobsOptions {
  const policy = QUEUES[name];
  return {
    attempts: policy.attempts,
    backoff: { type: 'exponential', delay: policy.backoffMs },
    removeOnComplete: { age: 24 * 3600, count: 10_000 },
    removeOnFail: { age: 7 * 24 * 3600 },
  };
}

/** BullMQ connection from a redis:// URL. `maxRetriesPerRequest: null` is required by BullMQ workers. */
export function redisConnection(url: string): ConnectionOptions {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    username: u.username ? decodeURIComponent(u.username) : undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: u.pathname && u.pathname !== '/' ? Number(u.pathname.slice(1)) : 0,
    tls: u.protocol === 'rediss:' ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}

/** Opens producers for the queues P0 uses, sharing one prefix. */
export class Queues {
  readonly events: Queue;
  readonly eventsDead: Queue;
  readonly maintenance: Queue;

  constructor(
    readonly connection: ConnectionOptions,
    readonly prefix: string,
  ) {
    this.events = new Queue('events', { connection, prefix, defaultJobOptions: jobDefaults('events') });
    this.eventsDead = new Queue(deadQueueName('events'), { connection, prefix });
    this.maintenance = new Queue('maintenance', { connection, prefix, defaultJobOptions: jobDefaults('maintenance') });
  }

  async close(): Promise<void> {
    await Promise.all([this.events.close(), this.eventsDead.close(), this.maintenance.close()]);
  }
}
