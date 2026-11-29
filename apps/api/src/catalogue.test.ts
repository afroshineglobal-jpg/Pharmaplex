import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './bootstrap';
import { loadConfig } from './config';
import { PrismaService } from './prisma/prisma.service';
import { dateText, nairaText } from './stock/catalogue.service';
import { addDays, lagosToday } from './stock/lagos-date';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let prisma: PrismaService;

async function token(slug: string, email: string) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { tenant: slug, email, password: 'Test@2026!' } });
  return res.json().accessToken as string;
}

async function fixture() {
  const slug = `cat-${randomUUID().slice(0, 8)}`;
  const tenant = await prisma.tenant.create({ data: { slug, name: 'Catalogue Test Ltd' } });
  const passwordHash = await argon2.hash('Test@2026!');
  const ids = await prisma.withTenant(tenant.id, async (tx) => {
    const t = { tenantId: tenant.id };
    const warehouse = await tx.location.create({ data: { ...t, name: 'Central Warehouse', kind: 'WAREHOUSE', city: 'Lagos' } });
    const branch = await tx.location.create({ data: { ...t, name: 'Ikeja Branch', kind: 'BRANCH', city: 'Lagos' } });
    const existing = await tx.product.create({
      data: { ...t, sku: 'PX-0007', name: 'Coartem 20mg/120mg', genericName: 'Artemether + Lumefantrine', dosageForm: 'Tablet', category: 'Antimalarial',
        unitName: 'tablet', packSize: 24, packPriceKobo: 450000n, packCostKobo: 324000n, barcode: '6151234567890' },
    });
    await tx.user.create({ data: { ...t, email: 'owner@t.ng', fullName: 'Owner', role: 'OWNER', passwordHash } });
    await tx.user.create({ data: { ...t, email: 'store@t.ng', fullName: 'Store', role: 'STOREKEEPER', passwordHash, locationId: warehouse.id } });
    await tx.user.create({ data: { ...t, email: 'cashier@t.ng', fullName: 'Cashier', role: 'CASHIER', passwordHash, locationId: branch.id } });
    return { warehouse: warehouse.id, branch: branch.id, existing: existing.id };
  });
  return { tenantId: tenant.id, ...ids, owner: await token(slug, 'owner@t.ng'), store: await token(slug, 'store@t.ng'), cashier: await token(slug, 'cashier@t.ng') };
}

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, tok: string, payload?: object) =>
  app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${tok}` }, payload });

const product = {
  name: 'Amoxil 500mg', genericName: 'Amoxicillin', strength: '500mg', dosageForm: 'Capsule', category: 'Antibiotic', unitName: 'capsule',
  packSize: 100, packPriceKobo: '550000', packCostKobo: '400000', sellLooseUnits: true, vatExempt: true, prescriptionOnly: true, reorderLevel: 200,
};

const future = addDays(lagosToday(), 400);
const [fy, fm, fd] = future.split('-');

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = app.get(PrismaService);
});

afterAll(async () => {
  await app?.close();
});

describe('reading spreadsheet values', () => {
  it('reads naira and Nigerian date forms', () => {
    expect(nairaText('₦4,500')).toBe('450000');
    expect(nairaText('4500.5')).toBe('450050');
    expect(nairaText('four')).toBeNull();
    expect(dateText('2027-03-31')).toBe('2027-03-31');
    expect(dateText('31/03/2027')).toBe('2027-03-31');
    expect(dateText('1-3-2027')).toBe('2027-03-01');
    expect(dateText('31/02/2027')).toBeNull();
    expect(dateText('03/2027')).toBeNull();
  });
});

describe('adding products', () => {
  it('adds a product with the next PX number, and refuses a barcode already used', async () => {
    const f = await fixture();
    const made = await call('POST', '/products', f.store, product);
    expect(made.statusCode).toBe(201);
    expect(made.json()).toMatchObject({ sku: 'PX-0008', name: 'Amoxil 500mg' });
    const own = await call('POST', '/products', f.owner, { ...product, name: 'Amoxil 250mg', sku: 'amx-250' });
    expect(own.json().sku).toBe('AMX-250');
    expect((await call('POST', '/products', f.owner, { ...product, name: 'Copy', barcode: '6151234567890' })).json().message).toMatch(/already used by Coartem/);
    expect((await call('POST', '/products', f.cashier, product)).statusCode).toBe(403);
    // The same name twice is refused; blank optional fields are stored as empty, so many products can have no barcode.
    expect((await call('POST', '/products', f.owner, { ...product, name: 'AMOXIL 500MG' })).json().message).toMatch(/already in the catalogue \(PX-0008\)/);
    for (const name of ['No Barcode A', 'No Barcode B']) {
      expect((await call('POST', '/products', f.owner, { ...product, name, barcode: '', sku: '', strength: '', manufacturer: '' })).statusCode).toBe(201);
    }
    const blank = await prisma.withTenant(f.tenantId, (tx) => tx.product.findFirstOrThrow({ where: { name: 'No Barcode A' } }));
    expect(blank).toMatchObject({ barcode: null, strength: null, manufacturer: null });
    const stock = (await call('GET', '/stock', f.owner)).json();
    expect(stock.find((r: { sku: string }) => r.sku === 'PX-0008')).toMatchObject({ onHand: 0, reorderLevel: 200 });
  });
});

describe('spreadsheet import', () => {
  const rows = () => [
    // A new product in two batches, at two locations
    { SKU: '', Name: 'Amoxil 500mg', 'Generic name': 'Amoxicillin', Strength: '500mg', Dosage_Form: 'Capsule', Category: 'Antibiotic', Unit: 'capsule',
      'Pack size': '100', 'Pack price': '5,500', 'Pack cost': '4000', 'Prescription only': 'yes', 'Sell loose': 'yes', Location: 'Central Warehouse',
      Batch: 'amx01', Expiry: `${fd}/${fm}/${fy}`, Packs: '10', 'Loose units': '' },
    { Name: 'Amoxil 500mg', Location: 'Ikeja Branch', Batch: 'AMX02', Expiry: future, Packs: '2', 'Loose units': '30' },
    // An existing product, found by barcode
    { Barcode: '6151234567890', Location: 'Central Warehouse', Batch: 'CT9', Expiry: future, Packs: '5' },
    // A product with no stock yet
    { Name: 'Vitamin C 1000mg', Generic_name: 'Ascorbic acid', Dosage_form: 'Tablet', Category: 'Vitamins', Unit: 'tablet', Pack_size: '30', Pack_price: '2500', Pack_cost: '1500' },
  ];

  it('checks every row first and changes nothing when any row is wrong', async () => {
    const f = await fixture();
    const bad = [
      ...rows(),
      { Name: 'Mystery', Location: 'Central Warehouse', Batch: 'X', Expiry: future, Packs: '1' },
      { Sku: 'PX-0007', Location: 'Abuja', Batch: 'X', Expiry: future, Packs: '1' },
      { Sku: 'PX-0007', Location: 'Ikeja Branch', Batch: 'OLD', Expiry: '2020-01-01', Packs: '1' },
      { Sku: 'PX-0007', Location: 'Ikeja Branch', Batch: 'CT9', Expiry: addDays(future, 5), Packs: '1' },
      { Sku: 'PX-0007', Location: 'Ikeja Branch', Batch: 'Q', Expiry: 'next year', Packs: '1' },
      { Sku: 'PX-0007', Location: 'Ikeja Branch', Batch: 'Q2', Expiry: future, Packs: 'two' },
    ];
    const res = (await call('POST', '/stock/import', f.owner, { rows: bad, dryRun: false })).json();
    expect(res.ok).toBe(false);
    expect(res.errors.map((e: { row: number }) => e.row)).toEqual([6, 7, 8, 9, 10, 11]);
    expect(res.errors[0].message).toMatch(/New product Mystery: fill in generic_name, dosage_form/);
    expect(res.errors[1].message).toMatch(/No location called "Abuja"/);
    expect(res.errors[2].message).toMatch(/already expired/);
    expect(res.errors[3].message).toMatch(/two expiry dates/);
    expect((await call('GET', '/stock', f.owner)).json()).toHaveLength(1);
  });

  it('previews, then adds the new products and receives every batch', async () => {
    const f = await fixture();
    const preview = (await call('POST', '/stock/import', f.owner, { rows: rows(), dryRun: true })).json();
    expect(preview).toMatchObject({ ok: true, dryRun: true, newProducts: 2, existingProducts: 1, stockLines: 3 });
    expect(preview.units).toEqual([
      // 10 packs of Amoxil at ₦4,000 + 5 packs of Coartem at ₦3,240
      { locationName: 'Central Warehouse', lines: 2, valueKobo: '5620000' },
      // 2 packs + 30 capsules of Amoxil
      { locationName: 'Ikeja Branch', lines: 1, valueKobo: '920000' },
    ]);
    expect((await call('GET', '/stock', f.owner)).json()).toHaveLength(1);

    const done = (await call('POST', '/stock/import', f.owner, { rows: rows(), dryRun: false })).json();
    expect(done).toMatchObject({ ok: true, dryRun: false });
    const stock = (await call('GET', '/stock', f.owner)).json();
    const by = (name: string) => stock.find((r: { name: string }) => r.name === name);
    expect(by('Amoxil 500mg')).toMatchObject({ sku: 'PX-0008', onHand: 1230, batchCount: 2 });
    expect(by('Coartem 20mg/120mg')).toMatchObject({ onHand: 120 });
    expect(by('Vitamin C 1000mg')).toMatchObject({ sku: 'PX-0009', onHand: 0 });
    const amoxil = await prisma.withTenant(f.tenantId, (tx) => tx.product.findFirstOrThrow({ where: { name: 'Amoxil 500mg' } }));
    expect(amoxil).toMatchObject({ prescriptionOnly: true, sellLooseUnits: true, vatExempt: true, packPriceKobo: 550000n });
    const receipts = await prisma.withTenant(f.tenantId, (tx) => tx.stockMovement.findMany({ where: { kind: 'RECEIPT', note: 'Spreadsheet import' } }));
    expect(receipts).toHaveLength(3);
    // The same file again only adds stock: the products are found, not added twice.
    const again = (await call('POST', '/stock/import', f.owner, { rows: rows(), dryRun: true })).json();
    expect(again).toMatchObject({ ok: true, newProducts: 0, existingProducts: 2 });
  });

  it('keeps the storekeeper to their own location, and the cashier out', async () => {
    const f = await fixture();
    const res = (await call('POST', '/stock/import', f.store, { rows: rows(), dryRun: true })).json();
    expect(res.errors).toEqual([{ row: 3, message: 'You can only add stock at your own location, not Ikeja Branch' }]);
    expect((await call('POST', '/stock/import', f.cashier, { rows: rows(), dryRun: true })).statusCode).toBe(403);
  });
});

describe('product information', () => {
  it('shows what a product is, and other makers of the same salts that are in stock', async () => {
    const f = await fixture();
    const base = { dosageForm: 'Tablet', category: 'Antimalarial', unitName: 'tablet', packSize: 6, packPriceKobo: '320000', packCostKobo: '200000', sellLooseUnits: false, vatExempt: true, prescriptionOnly: false };
    const lonart = (await call('POST', '/products', f.owner, { ...base, name: 'Lonart DS', genericName: 'Lumefantrine + Artemether', manufacturer: 'Bliss GVS' })).json();
    const lokmal = (await call('POST', '/products', f.owner, { ...base, name: 'Lokmal', genericName: 'Artemether + Lumefantrine', manufacturer: 'Emzor' })).json();
    await call('POST', '/products', f.owner, { ...base, name: 'P-Alaxin', genericName: 'Dihydroartemisinin + Piperaquine' });
    // Lonart is in stock at the warehouse only; Lokmal has none.
    await call('POST', '/stock/receipts', f.owner, { locationId: f.warehouse, productId: lonart.productId, batchNumber: 'L1', expiryDate: addDays(lagosToday(), 300), quantity: 60 });

    const info = (await call('GET', `/products/${f.existing}/info`, f.cashier)).json();
    expect(info).toMatchObject({ name: 'Coartem 20mg/120mg', salts: ['Artemether', 'Lumefantrine'], description: null });
    expect(info.similar).toEqual([expect.objectContaining({ name: 'Lonart DS', manufacturer: 'Bliss GVS', onHand: 60 })]);
    expect((await call('GET', `/products/${f.existing}/info?locationId=${f.branch}`, f.cashier)).json().similar).toEqual([]);
    expect((await call('GET', `/products/${lokmal.productId}/info`, f.owner)).json().similar.map((s: { name: string }) => s.name)).toEqual(['Lonart DS']);

    // Staff who look after stock can write the description; the cashier can only read it.
    expect((await call('PATCH', `/products/${f.existing}/info`, f.cashier, { description: 'x' })).statusCode).toBe(403);
    const saved = (await call('PATCH', `/products/${f.existing}/info`, f.store, { description: 'ACT for malaria.', uses: 'Uncomplicated malaria.', manufacturer: 'Novartis' })).json();
    expect(saved).toMatchObject({ description: 'ACT for malaria.', uses: 'Uncomplicated malaria.', manufacturer: 'Novartis' });
    expect((await call('PATCH', `/products/${f.existing}/info`, f.store, { uses: '' })).json().uses).toBeNull();
  });
});
