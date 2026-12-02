import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { catalogueItemSchema, supplierComparisonSchema, supplierScorecardSchema } from '@pharmaplex/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../bootstrap';
import { loadConfig } from '../../../config';
import { PrismaService } from '../../../prisma/prisma.service';
import { resetDemo } from '../../../seed/reset-demo';
import { DEMO_TENANT_SLUG } from '../../../seed/seed-demo';
import { supplierScore } from '../scoring';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let owner: string;
let cashier: string;

async function token(email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { tenant: DEMO_TENANT_SLUG, email, password: 'Demo@2026!' },
  });
  return (res.json() as { accessToken: string }).accessToken;
}
const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, auth: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { authorization: `Bearer ${auth}` } });

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await resetDemo(app.get(PrismaService), 'Demo@2026!');
  owner = await token('owner@demo.pharmaplex.ng');
  cashier = await token('cashier@demo.pharmaplex.ng');
}, 120_000);

afterAll(async () => {
  await app?.close();
});

describe('supplier score', () => {
  it('weighs what is known and leaves out what is not', () => {
    expect(supplierScore({ onTimePercent: 100, fillRatePercent: 100, priceIndex: 100, ownerStars: 5 })).toBe(5);
    expect(supplierScore({ onTimePercent: 50, fillRatePercent: 100, priceIndex: null, ownerStars: null })).toBe(3.8);
    expect(supplierScore({ onTimePercent: null, fillRatePercent: null, priceIndex: null, ownerStars: 4 })).toBe(4);
    expect(
      supplierScore({ onTimePercent: null, fillRatePercent: null, priceIndex: null, ownerStars: null }),
    ).toBeNull();
  });
});

describe('scorecards and catalogues', () => {
  it('rates every demo supplier from its deliveries, prices and the owner’s stars', async () => {
    const cards = supplierScorecardSchema
      .array()
      .parse((await call('GET', '/api/v1/suppliers/scorecards', cashier)).json().data);
    expect(cards).toHaveLength(6);
    const by = (start: string) => cards.find((c) => c.name.startsWith(start))!;
    expect(by('Marina').onTimePercent).toBe(100);
    expect(by('Savannah').onTimePercent).toBeLessThan(50);
    expect(by('Savannah').fillRatePercent).toBeLessThan(100);
    expect(by('Marina').score!).toBeGreaterThan(by('Savannah').score!);
    for (const c of cards) expect(c.catalogueSize).toBeGreaterThan(0);
  });

  it('prices a purchase order from the chosen supplier’s catalogue, and compares suppliers', async () => {
    const cards = supplierScorecardSchema
      .array()
      .parse((await call('GET', '/api/v1/suppliers/scorecards', owner)).json().data);
    const supplier = cards[0]!;
    const items = catalogueItemSchema
      .array()
      .parse((await call('GET', `/api/v1/suppliers/${supplier.supplierId}/catalogue`, owner)).json().data);
    const item = items[0]!;

    expect(
      (
        await call('PUT', `/api/v1/suppliers/${supplier.supplierId}/catalogue/${item.productId}`, cashier, {
          packCostKobo: '100',
          minPacks: 1,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call('PUT', `/api/v1/suppliers/${supplier.supplierId}/catalogue/${item.productId}`, owner, {
          packCostKobo: '1234',
          minPacks: 2,
        })
      ).statusCode,
    ).toBe(204);

    const compare = supplierComparisonSchema.parse(
      (await call('GET', `/api/v1/purchasing/compare?productIds=${item.productId}`, owner)).json().data,
    );
    expect(compare.suppliers.find((s) => s.supplierId === supplier.supplierId)!.prices[item.productId]).toMatchObject({
      packCostKobo: '1234',
      minPacks: 2,
    });

    const locations = (await call('GET', '/api/locations', owner)).json() as { id: string; kind: string }[];
    const order = await call('POST', '/api/purchase-orders', owner, {
      supplierId: supplier.supplierId,
      locationId: locations.find((l) => l.kind === 'WAREHOUSE')!.id,
      lines: [{ productId: item.productId, packs: 3 }],
    });
    expect(order.statusCode).toBe(201);
    expect(order.json().lines[0].packCostKobo).toBe('1234');

    const rated = await call('PATCH', `/api/v1/suppliers/${supplier.supplierId}/rating`, owner, {
      stars: 1,
      note: 'Testing',
    });
    expect(rated.json().data).toMatchObject({ ownerStars: 1, ownerNote: 'Testing' });
  });
});
