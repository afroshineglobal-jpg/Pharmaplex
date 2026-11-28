import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './bootstrap';
import { loadConfig } from './config';
import { PrismaService } from './prisma/prisma.service';
import { resetDemo } from './seed/reset-demo';
import { DEMO_TENANT_SLUG } from './seed/seed-demo';
import { addDays, lagosToday } from './stock/lagos-date';
import { applyMovement } from './stock/ledger';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let prisma: PrismaService;

const call = (method: 'GET' | 'POST' | 'PUT', url: string, tok: string, payload?: object) =>
  app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${tok}` }, payload });

async function fixture() {
  const slug = `shelf-${randomUUID().slice(0, 8)}`;
  const tenant = await prisma.tenant.create({ data: { slug, name: 'Shelf Test Ltd' } });
  const passwordHash = await argon2.hash('Test@2026!');
  const ids = await prisma.withTenant(tenant.id, async (tx) => {
    const t = { tenantId: tenant.id };
    const branch = await tx.location.create({ data: { ...t, name: 'Ikeja Branch', kind: 'BRANCH', city: 'Lagos' } });
    const other = await tx.location.create({ data: { ...t, name: 'Lekki Branch', kind: 'BRANCH', city: 'Lagos' } });
    const product = await tx.product.create({
      data: { ...t, sku: 'P1', name: 'Coartem', genericName: 'AL', dosageForm: 'Tablet', unitName: 'tablet', category: 'Antimalarial', packSize: 24, packPriceKobo: 450000n, packCostKobo: 324000n, barcode: '6150000000017' },
    });
    const owner = await tx.user.create({ data: { ...t, email: 'owner@t.ng', fullName: 'Owner', role: 'OWNER', passwordHash } });
    await tx.user.create({ data: { ...t, email: 'store@t.ng', fullName: 'Store', role: 'STOREKEEPER', passwordHash, locationId: branch.id } });
    await tx.user.create({ data: { ...t, email: 'cashier@t.ng', fullName: 'Cashier', role: 'CASHIER', passwordHash, locationId: branch.id } });
    const b = await tx.batch.create({ data: { ...t, productId: product.id, batchNumber: 'B1', expiryDate: new Date(`${addDays(lagosToday(), 300)}T00:00:00Z`) } });
    await applyMovement(tx, { ...t, productId: product.id, batchId: b.id, locationId: branch.id, kind: 'RECEIPT', quantity: 48, userId: owner.id });
    return { branch: branch.id, other: other.id, product: product.id };
  });
  const login = async (email: string) =>
    (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { tenant: slug, email, password: 'Test@2026!' } })).json().accessToken as string;
  return { ...ids, owner: await login('owner@t.ng'), store: await login('store@t.ng'), cashier: await login('cashier@t.ng') };
}

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = app.get(PrismaService);
});

afterAll(async () => {
  await app?.close();
});

describe('racks and shelves', () => {
  it('creates shelves, gives a product a home shelf, and shows it on the stock list, the till and the shelf', async () => {
    const f = await fixture();
    const made = await call('POST', '/shelves', f.store, { locationId: f.branch, code: 'a-2', rack: 'Rack A', label: 'Antimalarials' });
    expect(made.statusCode).toBe(201);
    const shelf = made.json();
    expect(shelf.code).toBe('A-2');
    expect((await call('POST', '/shelves', f.store, { locationId: f.branch, code: 'A-2', rack: 'Rack A' })).statusCode).toBe(409);
    expect((await call('POST', '/shelves', f.store, { locationId: f.other, code: 'B-1', rack: 'Rack B' })).statusCode).toBe(403);
    expect((await call('POST', '/shelves', f.cashier, { locationId: f.branch, code: 'C-1', rack: 'Rack C' })).statusCode).toBe(403);

    const otherShelf = (await call('POST', '/shelves', f.owner, { locationId: f.other, code: 'B-1', rack: 'Rack B' })).json();
    // A shelf from another branch can't be a home shelf here.
    expect((await call('PUT', `/products/${f.product}/placement`, f.owner, { locationId: f.branch, shelfId: otherShelf.id })).statusCode).toBe(404);
    expect((await call('PUT', `/products/${f.product}/placement`, f.store, { locationId: f.branch, shelfId: shelf.id })).json()).toEqual({ shelfCode: 'A-2' });

    const stock = (await call('GET', `/stock?locationId=${f.branch}`, f.cashier)).json();
    expect(stock[0].shelfCode).toBe('A-2');
    const till = (await call('GET', `/till/products?locationId=${f.branch}`, f.cashier)).json();
    expect(till[0].shelfCode).toBe('A-2');
    const detail = (await call('GET', `/shelves/${shelf.id}`, f.cashier)).json();
    expect(detail).toMatchObject({ code: 'A-2', locationName: 'Ikeja Branch', productCount: 1, emptyCount: 0 });
    expect(detail.products[0]).toMatchObject({ name: 'Coartem', onHand: 48 });
    expect((await call('GET', `/stock/products/${f.product}`, f.cashier)).json().placements).toEqual([
      { locationId: f.branch, shelfId: shelf.id, shelfCode: 'A-2', rack: 'Rack A' },
    ]);
    const list = (await call('GET', `/shelves?locationId=${f.branch}`, f.cashier)).json();
    expect(list).toEqual([expect.objectContaining({ code: 'A-2', productCount: 1 })]);

    // Moving it off the shelf.
    expect((await call('PUT', `/products/${f.product}/placement`, f.store, { locationId: f.branch, shelfId: null })).json()).toEqual({ shelfCode: null });
    expect((await call('GET', `/stock?locationId=${f.branch}`, f.cashier)).json()[0].shelfCode).toBeNull();
  });

  it('gives the demo a shelf for every product in every location', async () => {
    await resetDemo(prisma, 'Demo@2026!');
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { slug: DEMO_TENANT_SLUG } });
    const [products, locations, placements] = await prisma.withTenant(tenant.id, async (tx) => [
      await tx.product.count({ where: { active: true } }), await tx.location.count(), await tx.productPlacement.count(),
    ]);
    expect(placements).toBe(products * locations);
  }, 120_000);
});
