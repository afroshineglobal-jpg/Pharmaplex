import 'reflect-metadata';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { EventEnvelope } from '@pharmaplex/contracts';
import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadWorkerConfig } from './config/config';
import { Database } from './db/database';
import { type EventSubscriber, SubscriberRegistry } from './events/subscribers';
import { EventsProcessor, handleEventJob } from './processors/events.processor';
import { Queues, redisConnection } from './queues/queues';
import { eventJobId, OutboxRelay } from './relay/outbox-relay';
import { maintainOutboxPartitions } from './schedulers/outbox-partitions';
import { HealthServer } from './health/health-server';
import { WorkerModule } from './worker.module';

const DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://pharmaplex:pharmaplex@localhost:5432/pharmaplex';
const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
const logger = pino({ level: 'silent' });
const prefix = `ppx-test-${randomUUID().slice(0, 8)}`;

const db = new Database(DATABASE_URL, 4);
const queues = new Queues(redisConnection(REDIS_URL), prefix);
let tenantId: string;

/** Records what it receives, so tests can wait for it. */
class RecordingSubscriber implements EventSubscriber {
  readonly name = 'test.recorder';
  readonly eventTypes = ['test.ThingHappened'] as const;
  readonly seen: EventEnvelope[] = [];
  async handle(event: EventEnvelope) {
    this.seen.push(event);
  }
}

class FailingSubscriber implements EventSubscriber {
  readonly name = 'test.always-fails';
  readonly eventTypes = ['test.ThingFailed'] as const;
  async handle(): Promise<void> {
    throw new Error('boom');
  }
}

const recorder = new RecordingSubscriber();
const registry = new SubscriberRegistry([recorder, new FailingSubscriber()]);

/** Inserts an outbox row as the API would, with the envelope fields in payload.meta. */
async function insertEvent(type: string, data: object = {}, opts: { notify?: boolean; tenant?: string } = {}) {
  const id = randomUUID();
  const aggregateId = randomUUID();
  await db.asOwner(async (c) => {
    await c.query(
      `INSERT INTO integration.outbox (id, tenant_id, aggregate_type, aggregate_id, aggregate_version, event_type, payload)
       VALUES ($1, $2, 'test.Thing', $3, 1, $4, $5)`,
      [
        id,
        opts.tenant ?? tenantId,
        aggregateId,
        type,
        { data, meta: { version: 1, actor: 'test', correlationId: 'corr-1', locationId: null, causationId: null } },
      ],
    );
    if (opts.notify) await c.query(`SELECT pg_notify('ppx_outbox', '')`);
  });
  return { id, aggregateId };
}

async function waitFor<T>(check: () => Promise<T | undefined> | T | undefined, ms = 10_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value !== undefined && value !== false) return value;
    if (Date.now() > until) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 50));
  }
}

const inboxHas = async (consumer: string, eventId: string) =>
  (await db.pool.query('SELECT 1 FROM integration.inbox WHERE consumer = $1 AND event_id = $2', [consumer, eventId]))
    .rowCount === 1
    ? true
    : undefined;

beforeAll(async () => {
  const { rows } = await db.pool.query<{ id: string }>(
    `INSERT INTO tenants (id, slug, name) VALUES (gen_random_uuid(), $1, 'Worker test') RETURNING id`,
    [`wk-${randomUUID().slice(0, 8)}`],
  );
  tenantId = rows[0]!.id;
  // Earlier test runs may have left unpublished rows; publish them out of the way.
  await db.pool.query(`UPDATE integration.outbox SET published_at = now() WHERE published_at IS NULL`);
});

afterAll(async () => {
  await queues.events.obliterate({ force: true }).catch(() => undefined);
  await queues.eventsDead.obliterate({ force: true }).catch(() => undefined);
  await queues.maintenance.obliterate({ force: true }).catch(() => undefined);
  await queues.close();
  await db.close();
});

describe('outbox relay', () => {
  it('adds one job per subscriber and marks the rows published', async () => {
    const relay = new OutboxRelay(db, queues, registry, logger, {
      databaseUrl: DATABASE_URL,
      batchSize: 10,
      pollMs: 60_000,
    });
    const withSubscriber = await insertEvent('test.ThingHappened', { n: 1 });
    const withoutSubscriber = await insertEvent('test.NobodyListens');

    expect(await relay.drain()).toBeGreaterThanOrEqual(2);

    const job = await queues.events.getJob(eventJobId(withSubscriber.id, 'test.recorder'));
    expect(job?.data.envelope).toMatchObject({
      eventId: withSubscriber.id,
      type: 'test.ThingHappened',
      tenantId,
      aggregateId: withSubscriber.aggregateId,
      actor: 'test',
      correlationId: 'corr-1',
      payload: { n: 1 },
    });
    const { rows } = await db.pool.query(
      'SELECT id, published_at, attempts FROM integration.outbox WHERE id = ANY($1)',
      [[withSubscriber.id, withoutSubscriber.id]],
    );
    expect(rows.every((r) => r.published_at !== null && r.attempts === 1)).toBe(true);
    await queues.events.drain();
  });
});

describe('events processor', () => {
  it('runs the subscriber once and records it in the inbox', async () => {
    const processor = new EventsProcessor(db, queues, registry, logger, 4);
    const relay = new OutboxRelay(db, queues, registry, logger, {
      databaseUrl: DATABASE_URL,
      batchSize: 10,
      pollMs: 60_000,
    });
    processor.start();
    await relay.start();
    try {
      // Woken by NOTIFY alone: the poll is a minute away.
      const { id } = await insertEvent('test.ThingHappened', { n: 2 }, { notify: true });
      await waitFor(() => inboxHas('test.recorder', id));
      expect(recorder.seen.find((e) => e.eventId === id)?.payload).toEqual({ n: 2 });
    } finally {
      await relay.stop();
      await processor.stop();
    }
  });

  it('skips an event the subscriber has already handled', async () => {
    const { id } = await insertEvent('test.ThingHappened');
    const envelope: EventEnvelope = {
      eventId: id,
      type: 'test.ThingHappened',
      version: 1,
      tenantId,
      locationId: null,
      aggregateType: 'test.Thing',
      aggregateId: randomUUID(),
      aggregateVersion: 1,
      occurredAt: new Date().toISOString(),
      actor: 'system',
      correlationId: 'c',
      causationId: null,
      payload: {},
    };
    expect(await handleEventJob({ subscriber: 'test.recorder', envelope }, { db, registry })).toBe('handled');
    expect(await handleEventJob({ subscriber: 'test.recorder', envelope }, { db, registry })).toBe('duplicate');
  });

  it('rolls the inbox row back when the subscriber fails, and dead-letters after the last try', async () => {
    const processor = new EventsProcessor(db, queues, registry, logger, 1);
    processor.start();
    try {
      const eventId = randomUUID();
      const envelope = {
        eventId,
        type: 'test.ThingFailed',
        version: 1,
        tenantId,
        locationId: null,
        aggregateType: 'test.Thing',
        aggregateId: randomUUID(),
        aggregateVersion: 1,
        occurredAt: new Date().toISOString(),
        actor: 'system',
        correlationId: 'c',
        causationId: null,
        payload: {},
      };
      const jobId = eventJobId(eventId, 'test.always-fails');
      await queues.events.add(
        'test.ThingFailed',
        { subscriber: 'test.always-fails', envelope },
        { jobId, attempts: 1 },
      );
      const dead = await waitFor(async () => (await queues.eventsDead.getJob(jobId)) ?? undefined);
      expect(dead.data).toMatchObject({ subscriber: 'test.always-fails', error: 'boom' });
      expect(await inboxHas('test.always-fails', eventId)).toBeUndefined();
    } finally {
      await processor.stop();
    }
  });
});

describe('outbox partitions', () => {
  it('creates daily partitions ahead, moving rows out of the default partition', async () => {
    const parked = await insertEvent('test.NobodyListens');
    await maintainOutboxPartitions(db, logger);
    const today = new Date().toISOString().slice(0, 10).replaceAll('-', '');
    const { rows } = await db.pool.query(
      `SELECT tableoid::regclass::text AS part FROM integration.outbox WHERE id = $1`,
      [parked.id],
    );
    expect(rows[0].part).toBe(`integration.outbox_p${today}`);
    expect((await maintainOutboxPartitions(db, logger)).created).toEqual([]);
  });

  it('drops a day’s partition 14 days after it ends, once every row is published', async () => {
    const old = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const made = await maintainOutboxPartitions(db, logger, old);
    expect(made.created.length).toBeGreaterThan(0);
    const report = await maintainOutboxPartitions(db, logger);
    expect(report.dropped).toEqual(expect.arrayContaining(made.created));
  });
});

describe('the worker application', () => {
  let app: INestApplicationContext;

  it('starts, answers its health checks, relays a ping end to end, and stops', async () => {
    const config = loadWorkerConfig({
      NODE_ENV: 'test',
      DATABASE_URL,
      REDIS_URL,
      WORKER_PORT: '0',
      QUEUE_PREFIX: prefix,
      SCHEDULERS: 'false',
    });
    app = await NestFactory.createApplicationContext(WorkerModule.forRoot(config, logger), { logger: false });
    await app.init();
    const port = app.get(HealthServer).port;
    expect(port).toBeGreaterThan(0);
    const ready = await fetch(`http://127.0.0.1:${port}/health/ready`);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ status: 'ready', checks: { database: 'up', redis: 'up' } });

    const { id } = await insertEvent('diagnostics.PingRecorded', { note: 'hello' }, { notify: true });
    await waitFor(() => inboxHas('diagnostics.ping-logger', id));

    await app.close();
  });

  it('refuses to start without Redis', () => {
    expect(() => loadWorkerConfig({ DATABASE_URL })).toThrow(/REDIS_URL is required/);
  });
});
