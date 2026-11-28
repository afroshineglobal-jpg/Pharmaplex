import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './bootstrap';
import { loadConfig } from './config';
import { PrismaService } from './prisma/prisma.service';
import { seedDemo } from './seed/seed-demo';
import { seedDemoStock } from './seed/seed-stock';
import { applyMovement } from './stock/ledger';
import { addDays, lagosToday } from './stock/lagos-date';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let prisma: PrismaService;

interface Fixture {
  tenantId: string;
  warehouse: string;
  branch: string;
  productId: string;
  ownerId: string;
  owner: string;
  cashier: string;
}

async function token(slug: string, email: string, password: string) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { tenant: slug, email, password } });
  return res.json().accessToken as string;
}

async function fixture(): Promise<Fixture> {
  const slug = `stock-${randomUUID().slice(0, 8)}`;
  const tenant = await prisma.tenant.create({ data: { slug, name: 'Stock Test Ltd' } });
  const passwordHash = await argon2.hash('Test@2026!');
  const ids = await prisma.withTenant(tenant.id, async (tx) => {
    const t = { tenantId: tenant.id };
    const warehouse = await tx.location.create({ data: { ...t, name: 'WH', kind: 'WAREHOUSE', city: 'Lagos' } });
    const branch = await tx.location.create({ data: { ...t, name: 'Branch', kind: 'BRANCH', city: 'Lagos' } });
    const product = await tx.product.create({
      data: {
        ...t, sku: 'P1', name: 'Coartem 20/120', genericName: 'Artemether + Lumefantrine', dosageForm: 'Tablet',
        category: 'Antimalarial', unitName: 'tablet', packSize: 24, packPriceKobo: 450000n, packCostKobo: 324000n, reorderLevel: 48,
      },
    });
    const owner = await tx.user.create({ data: { ...t, email: 'owner@t.ng', fullName: 'Owner', role: 'OWNER', passwordHash } });
    await tx.user.create({ data: { ...t, email: 'cashier@t.ng', fullName: 'Cashier', role: 'CASHIER', passwordHash, locationId: branch.id } });
    await tx.user.create({ data: { ...t, email: 'pharm@t.ng', fullName: 'Pharm', role: 'PHARMACIST', passwordHash, locationId: branch.id } });
    return { warehouse: warehouse.id, branch: branch.id, productId: product.id, ownerId: owner.id };
  });
  return {
    tenantId: tenant.id, ...ids,
    owner: await token(slug, 'owner@t.ng', 'Test@2026!'),
    cashier: await token(slug, 'cashier@t.ng', 'Test@2026!'),
  };
}

const call = (method: 'GET' | 'POST', url: string, tok: string, payload?: object) =>
  app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${tok}` }, payload });

const receive = (f: Fixture, batchNumber: string, days: number, quantity: number, locationId = f.warehouse) =>
  call('POST', '/stock/receipts', f.owner, {
    locationId, productId: f.productId, batchNumber, expiryDate: addDays(lagosToday(), days), quantity,
  });

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = app.get(PrismaService);
});

afterAll(async () => {
  await app?.close();
});

describe('stock ledger', () => {
  it('receives stock into a batch and shows it on hand', async () => {
    const f = await fixture();
    expect((await receive(f, 'ab123', 200, 240)).statusCode).toBe(201);
    const list = (await call('GET', `/stock?locationId=${f.warehouse}`, f.owner)).json();
    expect(list[0]).toMatchObject({ onHand: 240, batchCount: 1, nearestExpiry: addDays(lagosToday(), 200) });

    // Same batch number with a different expiry is refused.
    expect((await receive(f, 'AB123', 300, 10)).statusCode).toBe(409);
    // Expired stock cannot be received.
    expect((await receive(f, 'OLD1', -1, 10)).statusCode).toBe(400);
  });

  it('transfers earliest-expiring batches first and records both sides', async () => {
    const f = await fixture();
    await receive(f, 'LATE', 400, 100);
    await receive(f, 'EARLY', 60, 10);
    const res = await call('POST', '/stock/transfers', f.owner, {
      fromLocationId: f.warehouse, toLocationId: f.branch, productId: f.productId, quantity: 15,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().picks.map((p: { batchNumber: string; quantity: number }) => [p.batchNumber, p.quantity])).toEqual([
      ['EARLY', 10], ['LATE', 5],
    ]);

    const detail = (await call('GET', `/stock/products/${f.productId}`, f.owner)).json();
    const at = (loc: string) => detail.batches.filter((b: { locationName: string }) => b.locationName === loc)
      .map((b: { batchNumber: string; quantity: number }) => [b.batchNumber, b.quantity]);
    expect(at('WH')).toEqual([['LATE', 95]]);
    expect(at('Branch')).toEqual([['EARLY', 10], ['LATE', 5]]);

    const early = detail.batches.find((b: { batchNumber: string }) => b.batchNumber === 'EARLY');
    const history = (await call('GET', `/stock/batches/${early.batchId}/history`, f.owner)).json();
    expect(history.movements.map((m: { kind: string; quantity: number }) => [m.kind, m.quantity])).toEqual([
      ['RECEIPT', 10], ['TRANSFER_OUT', -10], ['TRANSFER_IN', 10],
    ]);
  });

  it('refuses to transfer more than is unexpired and changes nothing', async () => {
    const f = await fixture();
    await receive(f, 'GOOD', 100, 20);
    const batch = await prisma.withTenant(f.tenantId, (tx) =>
      tx.batch.create({ data: { tenantId: f.tenantId, productId: f.productId, batchNumber: 'EXPIRED', expiryDate: new Date(`${addDays(lagosToday(), -5)}T00:00:00Z`) } }),
    );
    await prisma.withTenant(f.tenantId, (tx) =>
      applyMovement(tx, { tenantId: f.tenantId, productId: f.productId, batchId: batch.id, locationId: f.warehouse, kind: 'RECEIPT', quantity: 50, userId: f.ownerId }),
    );
    const res = await call('POST', '/stock/transfers', f.owner, {
      fromLocationId: f.warehouse, toLocationId: f.branch, productId: f.productId, quantity: 21,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toContain('Only 20');
    const list = (await call('GET', `/stock?locationId=${f.branch}`, f.owner)).json();
    expect(list[0].onHand).toBe(0);
  });

  it('never lets an adjustment take stock below zero', async () => {
    const f = await fixture();
    const { batchId } = (await receive(f, 'ADJ', 100, 5)).json();
    const bad = await call('POST', '/stock/adjustments', f.owner, { locationId: f.warehouse, batchId, quantity: -6, reason: 'DAMAGED' });
    expect(bad.statusCode).toBe(409);
    const ok = await call('POST', '/stock/adjustments', f.owner, { locationId: f.warehouse, batchId, quantity: -2, reason: 'DAMAGED' });
    expect(ok.statusCode).toBe(201);
    expect((await call('GET', `/stock?locationId=${f.warehouse}`, f.owner)).json()[0].onHand).toBe(3);
  });

  it('keeps the ledger append-only for the app role', async () => {
    const f = await fixture();
    await receive(f, 'LOCK', 100, 5);
    await expect(
      prisma.withTenant(f.tenantId, (tx) => tx.$executeRawUnsafe('UPDATE stock_movements SET quantity = 999')),
    ).rejects.toThrow(/permission denied/);
  });

  it('applies roles and home locations', async () => {
    const f = await fixture();
    const asCashier = await call('POST', '/stock/receipts', f.cashier, {
      locationId: f.branch, productId: f.productId, batchNumber: 'X', expiryDate: addDays(lagosToday(), 100), quantity: 1,
    });
    expect(asCashier.statusCode).toBe(403);
    const slug = (await prisma.tenant.findUniqueOrThrow({ where: { id: f.tenantId } })).slug;
    const pharm = await token(slug, 'pharm@t.ng', 'Test@2026!');
    const elsewhere = await call('POST', '/stock/receipts', pharm, {
      locationId: f.warehouse, productId: f.productId, batchNumber: 'X', expiryDate: addDays(lagosToday(), 100), quantity: 1,
    });
    expect(elsewhere.statusCode).toBe(403);
    // Everyone can read stock.
    expect((await call('GET', '/stock', f.cashier)).statusCode).toBe(200);
  });

  it('lists batches expiring soon with their value at cost', async () => {
    const f = await fixture();
    await receive(f, 'SOON', 30, 24);
    await receive(f, 'LATER', 365, 24);
    const rows = (await call('GET', '/stock/expiring?days=90', f.owner)).json();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ batchNumber: 'SOON', daysLeft: 30, quantity: 24, valueKobo: '324000' });
  });
});

describe('demo opening stock', () => {
  it('loads once and fills the dashboard', async () => {
    await seedDemo(prisma, 'Demo@2026!');
    const first = await seedDemoStock(prisma);
    expect(['created', 'exists']).toContain(first);
    expect(await seedDemoStock(prisma)).toBe('exists');
    const owner = await token('demo-pharmacy', 'owner@demo.pharmaplex.ng', 'Demo@2026!');
    const summary = (await call('GET', '/dashboard/summary', owner)).json();
    expect(BigInt(summary.stockValueKobo)).toBeGreaterThan(0n);
    expect(summary.expiringSoonCount).toBeGreaterThan(0);
    expect(summary.lowStockCount).toBeGreaterThan(0);
  });
});
