import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { LiveEvent } from '@pharmaplex/contracts';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './bootstrap';
import { loadConfig } from './config';
import { EventsService } from './events/events.service';
import { PrismaService } from './prisma/prisma.service';
import { seedDemo } from './seed/seed-demo';
import { seedDemoProcurement } from './seed/seed-procurement';
import { HISTORY_DAYS, seedDemoSales } from './seed/seed-sales';
import { seedDemoStock } from './seed/seed-stock';
import { addDays, lagosToday } from './stock/lagos-date';
import { applyMovement } from './stock/ledger';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let prisma: PrismaService;

interface Fixture {
  tenantId: string;
  branch: string;
  other: string;
  coartem: string;
  bandage: string;
  vatItem: string;
  ownerId: string;
  owner: string;
  cashier: string;
  store: string;
}

async function token(slug: string, email: string) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { tenant: slug, email, password: 'Test@2026!' } });
  return res.json().accessToken as string;
}

async function fixture(): Promise<Fixture> {
  const slug = `sale-${randomUUID().slice(0, 8)}`;
  const tenant = await prisma.tenant.create({ data: { slug, name: 'Sales Test Ltd' } });
  const passwordHash = await argon2.hash('Test@2026!');
  const ids = await prisma.withTenant(tenant.id, async (tx) => {
    const t = { tenantId: tenant.id };
    const branch = await tx.location.create({ data: { ...t, name: 'Ikeja Branch', kind: 'BRANCH', city: 'Lagos' } });
    const other = await tx.location.create({ data: { ...t, name: 'Lekki Branch', kind: 'BRANCH', city: 'Lagos' } });
    const base = { ...t, dosageForm: 'Tablet', unitName: 'tablet', category: 'Antimalarial', packSize: 24, packPriceKobo: 450000n, packCostKobo: 324000n };
    const coartem = await tx.product.create({ data: { ...base, sku: 'P1', name: 'Coartem', genericName: 'Artemether + Lumefantrine', sellLooseUnits: true } });
    const bandage = await tx.product.create({ data: { ...base, sku: 'P2', name: 'Crepe bandage', genericName: 'Bandage', unitName: 'roll', packSize: 12, packPriceKobo: 120000n, packCostKobo: 80000n, sellLooseUnits: false } });
    const vatItem = await tx.product.create({ data: { ...base, sku: 'P3', name: 'Glucometer', genericName: 'Glucometer', unitName: 'device', packSize: 1, packPriceKobo: 1000000n, packCostKobo: 700000n, vatExempt: false } });
    const owner = await tx.user.create({ data: { ...t, email: 'owner@t.ng', fullName: 'Owner', role: 'OWNER', passwordHash } });
    await tx.user.create({ data: { ...t, email: 'cashier@t.ng', fullName: 'Cashier', role: 'CASHIER', passwordHash, locationId: branch.id } });
    await tx.user.create({ data: { ...t, email: 'store@t.ng', fullName: 'Store', role: 'STOREKEEPER', passwordHash, locationId: branch.id } });
    // Stock at the branch: an early and a late batch of Coartem, one batch of each other product.
    const put = async (productId: string, batchNumber: string, days: number, quantity: number) => {
      const b = await tx.batch.create({ data: { ...t, productId, batchNumber, expiryDate: new Date(`${addDays(lagosToday(), days)}T00:00:00Z`) } });
      await applyMovement(tx, { ...t, productId, batchId: b.id, locationId: branch.id, kind: 'RECEIPT', quantity, userId: owner.id });
    };
    await put(coartem.id, 'LATE', 400, 48);
    await put(coartem.id, 'EARLY', 60, 10);
    await put(bandage.id, 'BND1', 500, 24);
    await put(vatItem.id, 'GLU1', 700, 3);
    return { branch: branch.id, other: other.id, coartem: coartem.id, bandage: bandage.id, vatItem: vatItem.id, ownerId: owner.id };
  });
  return {
    tenantId: tenant.id, ...ids,
    owner: await token(slug, 'owner@t.ng'), cashier: await token(slug, 'cashier@t.ng'), store: await token(slug, 'store@t.ng'),
  };
}

const call = (method: 'GET' | 'POST', url: string, tok: string, payload?: object) =>
  app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${tok}` }, payload });

const sale = (f: Fixture, lines: { productId: string; quantity: number }[], payments: { method: string; amountKobo: string }[], extra: object = {}) =>
  ({ id: randomUUID(), locationId: f.branch, lines, payments, ...extra });

const onHand = async (f: Fixture, productId: string) =>
  (await call('GET', `/stock?locationId=${f.branch}`, f.owner)).json().find((r: { productId: string }) => r.productId === productId).onHand;

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = app.get(PrismaService);
});

afterAll(async () => {
  await app?.close();
});

describe('selling', () => {
  it('sells packs and loose units earliest expiry first, recording each batch in the ledger', async () => {
    const f = await fixture();
    // 1 pack + 6 tablets = 30 tablets: 10 from EARLY, 20 from LATE. ₦4,500 + 6 x ₦187.50 = ₦5,625; cash ₦6,000.
    const res = await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.coartem, quantity: 30 }], [{ method: 'CASH', amountKobo: '600000' }]));
    expect(res.statusCode).toBe(201);
    const s = res.json();
    expect(s).toMatchObject({ number: 'IKE-000001', totalKobo: '562500', changeKobo: '37500', source: 'POS' });
    expect(s.lines.map((l: { batchNumber: string; quantity: number }) => [l.batchNumber, l.quantity])).toEqual([['EARLY', 10], ['LATE', 20]]);
    expect(s.lines.reduce((t: bigint, l: { amountKobo: string }) => t + BigInt(l.amountKobo), 0n)).toBe(562500n);
    expect(await onHand(f, f.coartem)).toBe(28);
    const movements = await prisma.withTenant(f.tenantId, (tx) => tx.stockMovement.findMany({ where: { reference: s.id } }));
    expect(movements.map((m) => [m.kind, m.quantity]).sort()).toEqual([['SALE', -10], ['SALE', -20]]);
  });

  it('stores a sale sent twice only once', async () => {
    const f = await fixture();
    const body = sale(f, [{ productId: f.coartem, quantity: 24 }], [{ method: 'TRANSFER', amountKobo: '450000' }]);
    const first = (await call('POST', '/sales', f.cashier, body)).json();
    const again = await call('POST', '/sales', f.cashier, body);
    expect(again.json()).toMatchObject({ id: first.id, number: first.number });
    expect(await onHand(f, f.coartem)).toBe(34);
  });

  it('refuses a sale it cannot fill and changes nothing', async () => {
    const f = await fixture();
    const res = await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.vatItem, quantity: 1 }, { productId: f.coartem, quantity: 59 }], [{ method: 'CASH', amountKobo: '99999999' }]));
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toContain('Only 58 tablets of Coartem');
    expect(await onHand(f, f.vatItem)).toBe(3);
    expect((await call('GET', `/sales?locationId=${f.branch}`, f.owner)).json()).toEqual([]);
  });

  it('adds VAT where due and checks the payments', async () => {
    const f = await fixture();
    const lines = [{ productId: f.vatItem, quantity: 1 }];
    // ₦10,000 + 7.5% VAT = ₦10,750
    expect((await call('POST', '/sales', f.cashier, sale(f, lines, [{ method: 'CARD', amountKobo: '1000000' }]))).json().message).toContain('short by 750.00');
    expect((await call('POST', '/sales', f.cashier, sale(f, lines, [{ method: 'CARD', amountKobo: '1100000' }]))).json().message).toContain('Only cash');
    const ok = await call('POST', '/sales', f.cashier, sale(f, lines, [{ method: 'CARD', amountKobo: '500000' }, { method: 'CASH', amountKobo: '600000' }]));
    expect(ok.json()).toMatchObject({ subtotalKobo: '1000000', vatKobo: '75000', totalKobo: '1075000', changeKobo: '25000' });
    // Whole packs only for the bandage.
    expect((await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.bandage, quantity: 5 }], [{ method: 'CASH', amountKobo: '100000' }]))).statusCode).toBe(400);
  });

  it('applies roles and home locations, and keeps sales unchangeable', async () => {
    const f = await fixture();
    const body = sale(f, [{ productId: f.coartem, quantity: 1 }], [{ method: 'CASH', amountKobo: '20000' }]);
    expect((await call('POST', '/sales', f.store, body)).statusCode).toBe(403);
    expect((await call('POST', '/sales', f.cashier, { ...body, locationId: f.other })).statusCode).toBe(403);
    expect((await call('POST', '/sales', f.cashier, body)).statusCode).toBe(201);
    await expect(prisma.withTenant(f.tenantId, (tx) => tx.$executeRawUnsafe('UPDATE sales SET total_kobo = 0'))).rejects.toThrow(/permission denied/);
  });

  it('tells open dashboards about a new sale', async () => {
    const f = await fixture();
    const seen: LiveEvent[] = [];
    const stop = app.get(EventsService).subscribe(f.tenantId, (e) => seen.push(e));
    await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.coartem, quantity: 2 }], [{ method: 'CASH', amountKobo: '50000' }]));
    await new Promise((r) => setTimeout(r, 20));
    stop();
    expect(seen).toMatchObject([{ type: 'sale.created', locationId: f.branch }]);
  });

  it('reports sales by day, product and payment, and shows today on the dashboard', async () => {
    const f = await fixture();
    await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.coartem, quantity: 24 }], [{ method: 'CASH', amountKobo: '500000' }]));
    await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.vatItem, quantity: 1 }], [{ method: 'TRANSFER', amountKobo: '1075000' }]));
    const report = (await call('GET', '/reports/sales?days=7', f.owner)).json();
    expect(report.days).toHaveLength(7);
    expect(report.days[6]).toMatchObject({ date: lagosToday(), count: 2, salesKobo: { [f.branch]: '1525000' } });
    expect(report.totals).toMatchObject({ salesKobo: '1525000', count: 2, averageBasketKobo: '762500' });
    expect(report.topProducts[0]).toMatchObject({ name: 'Glucometer', salesKobo: '1075000' });
    expect(report.paymentMix).toEqual([
      { method: 'CASH', amountKobo: '450000' }, { method: 'TRANSFER', amountKobo: '1075000' }, { method: 'CARD', amountKobo: '0' },
      { method: 'MOBILE_MONEY', amountKobo: '0' }, { method: 'INSURANCE', amountKobo: '0' },
    ]);
    const summary = (await call('GET', '/dashboard/summary', f.owner)).json();
    expect(summary).toMatchObject({ todaySalesKobo: '1525000', todaySalesCount: 2 });
    expect(summary.todayByLocation.find((l: { locationId: string }) => l.locationId === f.branch).count).toBe(2);
  });
});

describe('shifts and the till', () => {
  it('opens a shift, links sales to it, and closes with a cash count', async () => {
    const f = await fixture();
    expect((await call('GET', '/shifts/current', f.cashier)).body).toBe('null');
    expect((await call('POST', '/shifts', f.cashier, { locationId: f.other, openingFloatKobo: '1000000' })).statusCode).toBe(403);
    const opened = await call('POST', '/shifts', f.cashier, { locationId: f.branch, openingFloatKobo: '1000000' });
    expect(opened.statusCode).toBe(201);
    const shiftId = opened.json().id as string;
    expect((await call('POST', '/shifts', f.cashier, { locationId: f.branch, openingFloatKobo: '0' })).statusCode).toBe(409);

    // Cash ₦5,000 for a ₦4,500 pack (₦500 change), and a transfer for the glucometer.
    const cash = await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.coartem, quantity: 24 }], [{ method: 'CASH', amountKobo: '500000' }]));
    expect(cash.json()).toMatchObject({ shiftId, changeKobo: '50000' });
    await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.vatItem, quantity: 1 }], [{ method: 'TRANSFER', amountKobo: '1075000' }]));

    const current = (await call('GET', '/shifts/current', f.cashier)).json();
    expect(current).toMatchObject({ id: shiftId, salesCount: 2, salesKobo: '1525000', expectedCashKobo: '1450000', closedAt: null });
    expect(current.byMethod).toEqual([
      { method: 'CASH', amountKobo: '450000' }, { method: 'TRANSFER', amountKobo: '1075000' }, { method: 'CARD', amountKobo: '0' },
      { method: 'MOBILE_MONEY', amountKobo: '0' }, { method: 'INSURANCE', amountKobo: '0' },
    ]);

    // The cashier counts ₦200 short.
    const closed = await call('POST', `/shifts/${shiftId}/close`, f.cashier, { countedCashKobo: '1430000', note: 'Short ₦200' });
    expect(closed.json()).toMatchObject({ expectedCashKobo: '1450000', countedCashKobo: '1430000', differenceKobo: '-20000' });
    expect((await call('POST', `/shifts/${shiftId}/close`, f.cashier, { countedCashKobo: '0' })).statusCode).toBe(409);
    expect((await call('GET', '/shifts/current', f.cashier)).body).toBe('null');

    // A sale after closing belongs to no shift.
    const later = await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.bandage, quantity: 12 }], [{ method: 'CARD', amountKobo: '120000' }]));
    expect(later.json().shiftId).toBeNull();
    expect((await call('GET', `/shifts/${shiftId}`, f.owner)).json().salesCount).toBe(2);
  });

  it('lists products with unexpired stock for the till', async () => {
    const f = await fixture();
    const rows = (await call('GET', `/till/products?locationId=${f.branch}`, f.cashier)).json();
    expect(rows.find((r: { productId: string }) => r.productId === f.coartem)).toMatchObject({ onHand: 58, packSize: 24, sellLooseUnits: true });
    const elsewhere = (await call('GET', `/till/products?locationId=${f.other}`, f.owner)).json();
    expect(elsewhere.every((r: { onHand: number }) => r.onHand === 0)).toBe(true);
    expect((await call('POST', '/shifts', f.store, { locationId: f.branch, openingFloatKobo: '0' })).statusCode).toBe(403);
  });
});

describe('sales made offline', () => {
  it('keeps the till time, the shift and the offline mark, and stores a sale sent twice at once only once', async () => {
    const f = await fixture();
    const shiftId = (await call('POST', '/shifts', f.cashier, { locationId: f.branch, openingFloatKobo: '0' })).json().id as string;
    const soldAt = new Date(Date.now() - 40 * 60_000).toISOString();
    const body = sale(f, [{ productId: f.coartem, quantity: 6 }], [{ method: 'CASH', amountKobo: '200000' }], { soldAt, offline: true, shiftId });
    const [a, b] = await Promise.all([call('POST', '/sales', f.cashier, body), call('POST', '/sales', f.cashier, body)]);
    expect([a.statusCode, b.statusCode]).toEqual([201, 201]);
    expect(a.json().id).toBe(b.json().id);
    expect(a.json()).toMatchObject({ madeOffline: true, shiftId, soldAt: new Date(soldAt).toISOString() });
    const count = await prisma.withTenant(f.tenantId, (tx) => tx.sale.count({ where: { id: body.id } }));
    expect(count).toBe(1);
    expect(await onHand(f, f.coartem)).toBe(52);
    expect((await call('GET', '/shifts/current', f.cashier)).json().salesCount).toBe(1);
  });

  it('refuses an offline sale when another till sold the stock first', async () => {
    const f = await fixture();
    await call('POST', '/sales', f.owner, sale(f, [{ productId: f.vatItem, quantity: 3 }], [{ method: 'CARD', amountKobo: '3225000' }]));
    const late = await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.vatItem, quantity: 1 }], [{ method: 'CASH', amountKobo: '1075000' }], { offline: true }));
    expect(late.statusCode).toBe(409);
  });
});

describe('demo sales', () => {
  it('loads history once and today through the till', async () => {
    await seedDemo(prisma, 'Demo@2026!');
    await seedDemoStock(prisma);
    await seedDemoProcurement(prisma);
    expect(['created', 'exists']).toContain(await seedDemoSales(prisma));
    expect(await seedDemoSales(prisma)).toBe('exists');
    const owner = (await app.inject({
      method: 'POST', url: '/api/auth/login', payload: { tenant: 'demo-pharmacy', email: 'owner@demo.pharmaplex.ng', password: 'Demo@2026!' },
    })).json().accessToken as string;
    const report = (await call('GET', `/reports/sales?days=${HISTORY_DAYS}`, owner)).json();
    expect(report.totals.count).toBeGreaterThan(3000);
    expect(report.byLocation).toHaveLength(2);
  });
});
