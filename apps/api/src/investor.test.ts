import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './bootstrap';
import { loadConfig } from './config';
import { PrismaService } from './prisma/prisma.service';
import { resetDemo } from './seed/reset-demo';
import { DEMO_TENANT_SLUG } from './seed/seed-demo';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let prisma: PrismaService;

const login = async (who: string) =>
  (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { tenant: DEMO_TENANT_SLUG, email: `${who}@demo.pharmaplex.ng`, password: 'Demo@2026!' } }))
    .json().accessToken as string;
const call = (method: 'GET' | 'POST', url: string, tok: string, payload?: object) =>
  app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${tok}` }, payload });

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = app.get(PrismaService);
  // Start from a fresh demo company, whatever earlier tests left.
  await resetDemo(prisma, 'Demo@2026!');
}, 120_000);

afterAll(async () => {
  await app?.close();
});

describe('investor seat', () => {
  it('sees the overview and can change nothing', async () => {
    const investor = await login('investor');
    const res = await call('GET', '/investor/overview', investor);
    expect(res.statusCode).toBe(200);
    const o = res.json();
    expect(o.weeks).toHaveLength(13);
    expect(o.branches).toHaveLength(2);
    expect(BigInt(o.headline.revenue30Kobo)).toBeGreaterThan(0n);
    expect(BigInt(o.headline.annualRunRateKobo)).toBe(BigInt(o.headline.revenue30Kobo) * 12n);
    // Demo costs are 58% to 82% of price depending on the category.
    expect(o.headline.grossMarginPct).toBeGreaterThan(18);
    expect(o.headline.grossMarginPct).toBeLessThan(42);
    expect(new Set(o.categories.map((c: { grossMarginPct: number }) => c.grossMarginPct)).size).toBeGreaterThan(1);
    expect(o.categories.length).toBeLessThanOrEqual(7);
    expect(BigInt(o.stock.valueAtRetailKobo)).toBeGreaterThan(BigInt(o.stock.valueAtCostKobo));

    expect((await call('GET', '/stock', investor)).statusCode).toBe(200);
    const locationId = o.branches[0].locationId;
    expect((await call('POST', '/shifts', investor, { locationId, openingFloatKobo: '0' })).statusCode).toBe(403);
    expect((await call('POST', '/suppliers', investor, { name: 'X' })).statusCode).toBe(403);
    expect((await call('POST', '/demo/reset', investor, { confirm: 'RESET' })).statusCode).toBe(403);
  });

  it('is not open to cashiers', async () => {
    expect((await call('GET', '/investor/overview', await login('cashier'))).statusCode).toBe(403);
  });
});

describe('reset demo', () => {
  it('needs the owner to type RESET, then loads the demo again', async () => {
    const owner = await login('owner');
    expect((await call('POST', '/demo/reset', owner, {})).statusCode).toBe(400);
    const before = await prisma.tenant.findUniqueOrThrow({ where: { slug: DEMO_TENANT_SLUG } });
    const res = await call('POST', '/demo/reset', owner, { confirm: 'RESET' });
    expect(res.statusCode).toBe(200);
    const after = await prisma.tenant.findUniqueOrThrow({ where: { slug: DEMO_TENANT_SLUG } });
    expect(after.id).not.toBe(before.id);
    const fresh = await login('owner');
    const report = (await call('GET', '/reports/sales?days=90', fresh)).json();
    expect(report.totals.count).toBeGreaterThan(3000);
    expect((await call('GET', '/investor/overview', await login('investor'))).statusCode).toBe(200);
  }, 120_000);
});
