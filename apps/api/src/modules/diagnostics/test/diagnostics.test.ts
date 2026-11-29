import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { apiErrorSchema, outboxStatsSchema, pingRecordedSchema } from '@pharmaplex/contracts';
import { AggregateRoot } from '@pharmaplex/domain';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../bootstrap';
import { loadConfig } from '../../../config';
import { Commands } from '../../../platform/cqrs/buses';
import { AppCommand } from '../../../platform/cqrs/messages';
import { RequestContext } from '../../../platform/context/request-context';
import { TenantDb } from '../../../platform/db/tenant-db';
import { Outbox } from '../../../platform/events/outbox';
import { uuidv7 } from '../../../platform/ids';
import { PrismaService } from '../../../prisma/prisma.service';
import { DEMO_TENANT_SLUG, seedDemo } from '../../../seed/seed-demo';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let prisma: PrismaService;
let owner: string;
let cashier: string;
let tenantId: string;

async function token(email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { tenant: DEMO_TENANT_SLUG, email, password: 'Demo@2026!' },
  });
  return (res.json() as { accessToken: string }).accessToken;
}

const ping = (auth: string | null, body: object, key?: string) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/diagnostics/pings',
    payload: body,
    headers: { ...(auth && { authorization: `Bearer ${auth}` }), ...(key && { 'idempotency-key': key }) },
  });

/** Outbox rows are only visible to the system here (the test connects as the owner role). */
const outboxRowsFor = (aggregateId: string) => prisma.outboxEvent.findMany({ where: { aggregateId } });

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = app.get(PrismaService);
  await seedDemo(prisma, 'Demo@2026!');
  owner = await token('owner@demo.pharmaplex.ng');
  cashier = await token('cashier@demo.pharmaplex.ng');
  tenantId = (await prisma.tenant.findUniqueOrThrow({ where: { slug: DEMO_TENANT_SLUG } })).id;
});

afterAll(async () => {
  await app?.close();
});

describe('POST /api/v1/diagnostics/pings', () => {
  it('records the event in the outbox in the same transaction, with the envelope fields', async () => {
    const res = await ping(owner, { note: 'first' }, `k-${randomUUID()}`);
    expect(res.statusCode).toBe(201);
    const { data } = res.json() as { data: unknown };
    const result = pingRecordedSchema.parse(data);

    const rows = await outboxRowsFor(result.pingId);
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row).toMatchObject({
      id: result.eventId,
      tenantId,
      aggregateType: 'diagnostics.Ping',
      aggregateVersion: 1,
      eventType: 'diagnostics.PingRecorded',
      publishedAt: null,
    });
    expect(row.payload).toMatchObject({
      data: { note: 'first' },
      meta: { version: 1, correlationId: res.headers['x-request-id'], causationId: null },
    });
  });

  it('returns the first result again for a repeated Idempotency-Key and acts only once', async () => {
    const key = `k-${randomUUID()}`;
    const first = await ping(owner, { note: 'once' }, key);
    const again = await ping(owner, { note: 'once' }, key);
    expect(first.statusCode).toBe(201);
    expect(again.statusCode).toBe(200);
    expect(again.headers['idempotency-replayed']).toBe('true');
    const a = (first.json() as { data: { pingId: string } }).data;
    expect((again.json() as { data: unknown }).data).toEqual(a);
    expect(await outboxRowsFor(a.pingId)).toHaveLength(1);
  });

  it('refuses the same key for a different request', async () => {
    const key = `k-${randomUUID()}`;
    await ping(owner, { note: 'a' }, key);
    const res = await ping(owner, { note: 'b' }, key);
    expect(res.statusCode).toBe(409);
    expect(apiErrorSchema.parse(res.json()).error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('works without a key, and rejects a malformed one', async () => {
    expect((await ping(owner, {})).statusCode).toBe(201);
    const bad = await ping(owner, {}, 'short');
    expect(bad.statusCode).toBe(400);
    expect(apiErrorSchema.parse(bad.json()).error.code).toBe('BAD_REQUEST');
  });

  it('answers a bad body with VALIDATION_FAILED and field issues', async () => {
    const res = await ping(owner, { note: 'x'.repeat(201) });
    expect(res.statusCode).toBe(422);
    const body = apiErrorSchema.parse(res.json());
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details).toMatchObject({ issues: [{ path: ['note'] }] });
  });

  it('checks the permission from the command policy', async () => {
    const forbidden = await ping(cashier, {});
    expect(forbidden.statusCode).toBe(403);
    expect(apiErrorSchema.parse(forbidden.json()).error.code).toBe('FORBIDDEN');
    expect((await ping(null, {})).statusCode).toBe(401);
  });
});

describe('GET /api/v1/diagnostics/outbox', () => {
  it('counts unpublished events and lists recent pings for the caller’s tenant', async () => {
    await ping(owner, { note: 'listed' });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/diagnostics/outbox',
      headers: { authorization: `Bearer ${owner}` },
    });
    expect(res.statusCode).toBe(200);
    const stats = outboxStatsSchema.parse((res.json() as { data: unknown }).data);
    expect(stats.unpublished).toBeGreaterThan(0);
    expect(stats.recentPings[0]?.note).toBe('listed');
  });
});

describe('tenant transaction and outbox', () => {
  const ctxFor = (t: string) => ({
    requestId: uuidv7(),
    tenantId: t,
    userId: randomUUID(),
    role: 'OWNER',
    locationId: null,
  });

  class Thing extends AggregateRoot {
    protected readonly aggregateType = 'test.Thing';
    static make() {
      const t = new Thing(uuidv7(), 0);
      t.record('test.ThingMade', {});
      return t;
    }
  }

  it('hides one tenant’s outbox from another (row-level security)', async () => {
    const other = await prisma.tenant.create({ data: { slug: `t-${randomUUID().slice(0, 8)}`, name: 'Other' } });
    const db = app.get(TenantDb);
    const seen = await RequestContext.run(ctxFor(other.id), () => db.read((tx) => tx.outboxEvent.count()));
    expect(seen).toBe(0);
  });

  it('rolls the event back with the change when the handler fails', async () => {
    const db = app.get(TenantDb);
    const outbox = app.get(Outbox);
    const thing = Thing.make();
    await expect(
      RequestContext.run(ctxFor(tenantId), () =>
        db.run(async () => {
          await outbox.add(thing.pullEvents());
          throw new Error('handler failed after writing');
        }),
      ),
    ).rejects.toThrow('handler failed');
    expect(await outboxRowsFor(thing.id)).toHaveLength(0);
  });

  it('refuses writes inside a read-only transaction', async () => {
    const db = app.get(TenantDb);
    const outbox = app.get(Outbox);
    await expect(
      RequestContext.run(ctxFor(tenantId), () => db.read(() => outbox.add(Thing.make().pullEvents()))),
    ).rejects.toThrow(/read-only/);
  });

  it('refuses a command class without @Policy()', async () => {
    class Unguarded extends AppCommand<void> {}
    await expect(
      RequestContext.run(ctxFor(tenantId), () => app.get(Commands).execute(new Unguarded())),
    ).rejects.toThrow(/has no @Policy/);
  });
});
