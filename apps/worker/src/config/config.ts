import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z
    .string({ required_error: 'DATABASE_URL is required' })
    .regex(/^postgres(ql)?:\/\//, 'DATABASE_URL must be a postgresql:// URL'),
  REDIS_URL: z
    .string({ required_error: 'REDIS_URL is required: the worker cannot run without Redis' })
    .regex(/^rediss?:\/\//, 'REDIS_URL must be a redis:// URL'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  SERVICE_VERSION: z.string().default('dev'),
  /** Port of the worker's own /health endpoints (not public). */
  WORKER_PORT: z.coerce.number().int().min(0).max(65535).default(3001),
  /** Prefix of every BullMQ key in Redis, so environments can share a Redis safely. */
  QUEUE_PREFIX: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .default('ppx'),
  /** Outbox rows taken per relay round. */
  RELAY_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
  /** Fallback poll when no NOTIFY arrives. */
  RELAY_POLL_MS: z.coerce.number().int().min(100).max(60_000).default(1000),
  /** Concurrent jobs on the events queue. */
  EVENTS_CONCURRENCY: z.coerce.number().int().min(1).max(200).default(20),
  /** Set to "false" to run without repeatable jobs (tests). */
  SCHEDULERS: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
});

export interface WorkerConfig {
  environment: 'development' | 'test' | 'production';
  databaseUrl: string;
  redisUrl: string;
  logLevel: string;
  serviceVersion: string;
  port: number;
  queuePrefix: string;
  relayBatchSize: number;
  relayPollMs: number;
  eventsConcurrency: number;
  schedulers: boolean;
}

/** Reads and validates the environment once; one error names every bad variable. */
export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join('; '));
  const e = parsed.data;
  return {
    environment: e.NODE_ENV,
    databaseUrl: e.DATABASE_URL,
    redisUrl: e.REDIS_URL,
    logLevel: e.LOG_LEVEL ?? (e.NODE_ENV === 'test' ? 'warn' : 'info'),
    serviceVersion: e.SERVICE_VERSION,
    port: e.WORKER_PORT,
    queuePrefix: e.QUEUE_PREFIX,
    relayBatchSize: e.RELAY_BATCH_SIZE,
    relayPollMs: e.RELAY_POLL_MS,
    eventsConcurrency: e.EVENTS_CONCURRENCY,
    schedulers: e.SCHEDULERS,
  };
}

export const WORKER_CONFIG = Symbol('WORKER_CONFIG');
