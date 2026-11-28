import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './bootstrap';
import { loadConfig } from './config';
import { PrismaService } from './prisma/prisma.service';
import { seedDemo } from './seed/seed-demo';
import { seedDemoProcurement } from './seed/seed-procurement';
import { seedDemoStock } from './seed/seed-stock';
import { addDays, lagosToday } from './stock/lagos-date';
import { applyMovement } from './stock/ledger';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let prisma: PrismaService;

interface Fixture {
  tenantId: string;
  slug: string;
  warehouse: string;
  branch: string;
  coartem: string;
  amoxil: string;
  ownerId: string;
  owner: string;
  cashier: string;
  pharmacist: string;
}

async function token(slug: string, email: string) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { tenant: slug, email, password: 'Test@2026!' } });
  return res.json().accessToken as string;
}

async function fixture(): Promise<Fixture> {
  const slug = `po-${randomUUID().slice(0, 8)}`;
  const tenant = await prisma.tenant.create({ data: { slug, name: 'Procurement Test Ltd' } });
  const passwordHash = await argon2.hash('Test@2026!');
  const ids = await prisma.withTenant(tenant.id, async (tx) => {
    const t = { tenantId: tenant.id };
    const warehouse = await tx.location.create({ data: { ...t, name: 'WH', kind: 'WAREHOUSE', city: 'Lagos' } });
    const branch = await tx.location.create({ data: { ...t, name: 'Branch', kind: 'BRANCH', city: 'Lagos' } });
    const base = { ...t, dosageForm: 'Tablet', unitName: 'tablet', packSize: 24, packPriceKobo: 450000n, packCostKobo: 324000n, reorderLevel: 48 };
    const coartem = await tx.product.create({ data: { ...base, sku: 'P1', name: 'Coartem', genericName: 'Artemether + Lumefantrine', category: 'Antimalarial' } });
    const amoxil = await tx.product.create({ data: { ...base, sku: 'P2', name: 'Amoxil', genericName: 'Amoxicillin', category: 'Antibiotic', packSize: 10, packCostKobo: 150000n, reorderLevel: 20 } });
    const owner = await tx.user.create({ data: { ...t, email: 'owner@t.ng', fullName: 'Owner', role: 'OWNER', passwordHash } });
    await tx.user.create({ data: { ...t, email: 'cashier@t.ng', fullName: 'Cashier', role: 'CASHIER', passwordHash, locationId: branch.id } });
    await tx.user.create({ data: { ...t, email: 'pharm@t.ng', fullName: 'Pharm', role: 'PHARMACIST', passwordHash, locationId: branch.id } });
    return { warehouse: warehouse.id, branch: branch.id, coartem: coartem.id, amoxil: amoxil.id, ownerId: owner.id };
  });
  return {
    tenantId: tenant.id, slug, ...ids,
    owner: await token(slug, 'owner@t.ng'),
    cashier: await token(slug, 'cashier@t.ng'),
    pharmacist: await token(slug, 'pharm@t.ng'),
  };
}

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, tok: string, payload?: object) =>
  app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${tok}` }, payload });

async function supplier(f: Fixture, name = 'Marina Pharma') {
  const res = await call('POST', '/suppliers', f.owner, { name, city: 'Lagos', leadTimeDays: 2 });
  expect(res.statusCode).toBe(201);
  return res.json().id as string;
}

async function sentOrder(f: Fixture, supplierId: string, lines = [{ productId: f.coartem, packs: 10 }]) {
  const created = await call('POST', '/purchase-orders', f.owner, { supplierId, locationId: f.warehouse, lines });
  expect(created.statusCode).toBe(201);
  const sent = await call('POST', `/purchase-orders/${created.json().id}/send`, f.owner);
  expect(sent.statusCode).toBe(201);
  return sent.json();
}

const onHand = async (f: Fixture, locationId: string, productId: string) =>
  (await call('GET', `/stock/products/${productId}`, f.owner)).json().batches
    .filter((b: { locationId: string }) => b.locationId === locationId)
    .reduce((t: number, b: { quantity: number }) => t + b.quantity, 0);

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = app.get(PrismaService);
});

afterAll(async () => {
  await app?.close();
});

describe('purchase orders', () => {
  it('goes from draft to sent to partly and fully received, putting stock in the ledger', async () => {
    const f = await fixture();
    const s = await supplier(f);
    const draft = (await call('POST', '/purchase-orders', f.owner, {
      supplierId: s, locationId: f.warehouse, lines: [{ productId: f.coartem, packs: 10 }, { productId: f.amoxil, packs: 5, packCostKobo: '140000' }],
    })).json();
    expect(draft).toMatchObject({ number: 'PO-000001', status: 'DRAFT', totalKobo: String(10 * 324000 + 5 * 140000) });

    const sent = (await call('POST', `/purchase-orders/${draft.id}/send`, f.owner)).json();
    expect(sent.status).toBe('SENT');
    expect(sent.expectedDate).toBe(addDays(lagosToday(), 2));

    const coartemLine = sent.lines.find((l: { productId: string }) => l.productId === f.coartem);
    const amoxilLine = sent.lines.find((l: { productId: string }) => l.productId === f.amoxil);
    // Two batches of Coartem arrive, Amoxil not yet.
    const part = await call('POST', `/purchase-orders/${draft.id}/receipts`, f.owner, {
      supplierInvoice: 'INV-1',
      lines: [
        { lineId: coartemLine.id, batchNumber: 'c-1', expiryDate: addDays(lagosToday(), 300), packs: 6 },
        { lineId: coartemLine.id, batchNumber: 'C-2', expiryDate: addDays(lagosToday(), 400), packs: 4 },
      ],
    });
    expect(part.statusCode).toBe(201);
    expect(part.json()).toMatchObject({ status: 'PARTLY_RECEIVED', receivedPercent: 66 });
    expect(part.json().receipts[0]).toMatchObject({ number: 'GRN-000001', supplierInvoice: 'INV-1' });
    expect(part.json().receipts[0].lines.map((l: { batchNumber: string }) => l.batchNumber)).toEqual(['C-1', 'C-2']);
    expect(await onHand(f, f.warehouse, f.coartem)).toBe(240);

    const rest = await call('POST', `/purchase-orders/${draft.id}/receipts`, f.owner, {
      lines: [{ lineId: amoxilLine.id, batchNumber: 'A-1', expiryDate: addDays(lagosToday(), 500), packs: 5 }],
    });
    expect(rest.json()).toMatchObject({ status: 'RECEIVED', receivedPercent: 100 });
    expect(await onHand(f, f.warehouse, f.amoxil)).toBe(50);

    // The ledger rows point at their goods received note.
    const receiptId = part.json().receipts[0].id;
    const movements = await prisma.withTenant(f.tenantId, (tx) => tx.stockMovement.findMany({ where: { reference: receiptId } }));
    expect(movements.map((m) => m.quantity).sort()).toEqual([144, 96]);
  });

  it('refuses receiving more than was ordered, expired batches, and goods on a draft', async () => {
    const f = await fixture();
    const s = await supplier(f);
    const draft = (await call('POST', '/purchase-orders', f.owner, { supplierId: s, locationId: f.warehouse, lines: [{ productId: f.coartem, packs: 3 }] })).json();
    const lineId = draft.lines[0].id;
    const good = { lineId, batchNumber: 'B1', expiryDate: addDays(lagosToday(), 300), packs: 3 };
    expect((await call('POST', `/purchase-orders/${draft.id}/receipts`, f.owner, { lines: [good] })).statusCode).toBe(409);

    await call('POST', `/purchase-orders/${draft.id}/send`, f.owner);
    const over = await call('POST', `/purchase-orders/${draft.id}/receipts`, f.owner, {
      lines: [good, { ...good, batchNumber: 'B2' }],
    });
    expect(over.statusCode).toBe(409);
    expect(over.json().message).toContain('Only 3 packs');
    const expired = await call('POST', `/purchase-orders/${draft.id}/receipts`, f.owner, { lines: [{ ...good, expiryDate: lagosToday() }] });
    expect(expired.statusCode).toBe(400);
    // Nothing was received by the refused attempts.
    expect(await onHand(f, f.warehouse, f.coartem)).toBe(0);
    expect((await call('GET', `/purchase-orders/${draft.id}`, f.owner)).json()).toMatchObject({ status: 'SENT', receipts: [] });
  });

  it('only changes drafts, and cancels only before goods arrive', async () => {
    const f = await fixture();
    const s = await supplier(f);
    const draft = (await call('POST', '/purchase-orders', f.owner, { supplierId: s, locationId: f.warehouse, lines: [{ productId: f.coartem, packs: 3 }] })).json();
    const edited = await call('PATCH', `/purchase-orders/${draft.id}`, f.owner, { lines: [{ productId: f.amoxil, packs: 7 }], note: 'Changed' });
    expect(edited.json().lines.map((l: { name: string; orderedPacks: number }) => [l.name, l.orderedPacks])).toEqual([['Amoxil', 7]]);

    const sent = await sentOrder(f, s);
    expect((await call('PATCH', `/purchase-orders/${sent.id}`, f.owner, { note: 'late' })).statusCode).toBe(409);
    expect((await call('POST', `/purchase-orders/${sent.id}/cancel`, f.owner)).json().status).toBe('CANCELLED');

    const partly = await sentOrder(f, s);
    await call('POST', `/purchase-orders/${partly.id}/receipts`, f.owner, {
      lines: [{ lineId: partly.lines[0].id, batchNumber: 'P1', expiryDate: addDays(lagosToday(), 300), packs: 1 }],
    });
    expect((await call('POST', `/purchase-orders/${partly.id}/cancel`, f.owner)).statusCode).toBe(409);
  });

  it('numbers orders per tenant and keeps them private to the tenant', async () => {
    const a = await fixture();
    const b = await fixture();
    const order = await sentOrder(a, await supplier(a));
    expect(order.number).toBe('PO-000001');
    expect((await sentOrder(b, await supplier(b))).number).toBe('PO-000001');
    expect((await call('GET', `/purchase-orders/${order.id}`, b.owner)).statusCode).toBe(404);
    expect((await call('GET', '/purchase-orders', b.owner)).json()).toHaveLength(1);
  });

  it('keeps goods received notes unchangeable for the app role', async () => {
    const f = await fixture();
    const order = await sentOrder(f, await supplier(f));
    await call('POST', `/purchase-orders/${order.id}/receipts`, f.owner, {
      lines: [{ lineId: order.lines[0].id, batchNumber: 'G1', expiryDate: addDays(lagosToday(), 300), packs: 2 }],
    });
    await expect(
      prisma.withTenant(f.tenantId, (tx) => tx.$executeRawUnsafe(`UPDATE goods_receipts SET supplier_invoice = 'x'`)),
    ).rejects.toThrow(/permission denied/);
  });

  it('applies roles and home locations', async () => {
    const f = await fixture();
    const s = await supplier(f);
    const body = { supplierId: s, locationId: f.branch, lines: [{ productId: f.coartem, packs: 1 }] };
    expect((await call('POST', '/purchase-orders', f.cashier, body)).statusCode).toBe(403);
    expect((await call('POST', '/purchase-orders', f.pharmacist, { ...body, locationId: f.warehouse })).statusCode).toBe(403);
    expect((await call('POST', '/purchase-orders', f.pharmacist, body)).statusCode).toBe(201);
    expect((await call('GET', '/purchase-orders', f.cashier)).statusCode).toBe(200);
    expect((await call('POST', '/suppliers', f.owner, { name: 'marina pharma', city: 'Lagos' })).statusCode).toBe(409);
  });
});

describe('reorder suggestions', () => {
  it('suggests whole packs for low products and turns them into draft orders per supplier', async () => {
    const f = await fixture();
    const s1 = await supplier(f, 'Antimalarial Co');
    const s2 = await supplier(f, 'Antibiotic Co');
    // Coartem: 10 tablets at the branch against a level of 48. Amoxil: none.
    const batch = await prisma.withTenant(f.tenantId, async (tx) => {
      const b = await tx.batch.create({ data: { tenantId: f.tenantId, productId: f.coartem, batchNumber: 'LOW', expiryDate: new Date(`${addDays(lagosToday(), 200)}T00:00:00Z`) } });
      await applyMovement(tx, { tenantId: f.tenantId, productId: f.coartem, batchId: b.id, locationId: f.branch, kind: 'RECEIPT', quantity: 10, userId: f.ownerId });
      return b;
    });
    expect(batch.id).toBeTruthy();

    const before = (await call('GET', `/reorder-suggestions?locationId=${f.branch}`, f.owner)).json();
    expect(before.map((r: { name: string; suggestedPacks: number }) => [r.name, r.suggestedPacks])).toEqual([['Amoxil', 6], ['Coartem', 6]]);

    const items = before.map((r: { productId: string; suggestedPacks: number }) => ({ productId: r.productId, packs: r.suggestedPacks }));
    // No usual supplier yet.
    expect((await call('POST', '/reorder-suggestions/orders', f.owner, { locationId: f.branch, items })).statusCode).toBe(400);

    await call('PATCH', `/products/${f.coartem}/preferred-supplier`, f.owner, { supplierId: s1 });
    await call('PATCH', `/products/${f.amoxil}/preferred-supplier`, f.owner, { supplierId: s2 });
    const orders = await call('POST', '/reorder-suggestions/orders', f.owner, { locationId: f.branch, items });
    expect(orders.statusCode).toBe(201);
    expect(orders.json().map((o: { supplierName: string; status: string; lineCount: number }) => [o.supplierName, o.status, o.lineCount]).sort())
      .toEqual([['Antibiotic Co', 'DRAFT', 1], ['Antimalarial Co', 'DRAFT', 1]]);

    // What is now on order is not suggested again.
    expect((await call('GET', `/reorder-suggestions?locationId=${f.branch}`, f.owner)).json()).toEqual([]);
  });
});

describe('demo suppliers and orders', () => {
  it('loads once with orders in every state and shows them on the dashboard', async () => {
    await seedDemo(prisma, 'Demo@2026!');
    await seedDemoStock(prisma);
    expect(['created', 'exists']).toContain(await seedDemoProcurement(prisma));
    expect(await seedDemoProcurement(prisma)).toBe('exists');
    const owner = (await app.inject({
      method: 'POST', url: '/api/auth/login', payload: { tenant: 'demo-pharmacy', email: 'owner@demo.pharmaplex.ng', password: 'Demo@2026!' },
    })).json().accessToken as string;
    const orders = (await call('GET', '/purchase-orders', owner)).json();
    expect(new Set(orders.map((o: { status: string }) => o.status))).toEqual(new Set(['RECEIVED', 'PARTLY_RECEIVED', 'SENT', 'DRAFT']));
    const summary = (await call('GET', '/dashboard/summary', owner)).json();
    expect(summary.openOrderCount).toBe(2);
    expect(BigInt(summary.onOrderValueKobo)).toBeGreaterThan(0n);
    expect((await call('GET', '/suppliers', owner)).json()).toHaveLength(6);
  });
});
