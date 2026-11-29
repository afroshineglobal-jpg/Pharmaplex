import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './bootstrap';
import { loadConfig } from './config';
import { PrismaService } from './prisma/prisma.service';
import { DEMO_CUSTOMERS, seedDemoLoyalty } from './seed/seed-loyalty';
import { seedDemo } from './seed/seed-demo';
import { seedDemoStock } from './seed/seed-stock';
import { addDays, lagosToday } from './stock/lagos-date';
import { applyMovement } from './stock/ledger';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let prisma: PrismaService;

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

interface Fixture {
  tenantId: string; slug: string; branch: string; other: string;
  coartem: string; amoxil: string; glucometer: string; pharmacistId: string;
  owner: string; cashier: string; pharmacist: string; store: string;
}

async function token(slug: string, email: string) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { tenant: slug, email, password: 'Test@2026!' } });
  return res.json().accessToken as string;
}

async function fixture(): Promise<Fixture> {
  const slug = `loy-${randomUUID().slice(0, 8)}`;
  const tenant = await prisma.tenant.create({ data: { slug, name: 'Loyalty Test Ltd' } });
  const passwordHash = await argon2.hash('Test@2026!');
  const ids = await prisma.withTenant(tenant.id, async (tx) => {
    const t = { tenantId: tenant.id };
    const branch = await tx.location.create({ data: { ...t, name: 'Ikeja Branch', kind: 'BRANCH', city: 'Lagos' } });
    const other = await tx.location.create({ data: { ...t, name: 'Lekki Branch', kind: 'BRANCH', city: 'Lagos' } });
    const base = { ...t, dosageForm: 'Tablet', unitName: 'tablet', packSize: 24, packPriceKobo: 450000n, packCostKobo: 324000n };
    const coartem = await tx.product.create({ data: { ...base, sku: 'P1', name: 'Coartem', genericName: 'Artemether', category: 'Antimalarial', sellLooseUnits: true } });
    const amoxil = await tx.product.create({ data: { ...base, sku: 'P2', name: 'Amoxil 500mg', genericName: 'Amoxicillin', category: 'Antibiotic', packSize: 10, packPriceKobo: 200000n, packCostKobo: 150000n, prescriptionOnly: true } });
    const glucometer = await tx.product.create({ data: { ...base, sku: 'P3', name: 'Glucometer', genericName: 'Glucometer', category: 'Devices', unitName: 'device', packSize: 1, packPriceKobo: 1000000n, packCostKobo: 700000n, vatExempt: false } });
    const owner = await tx.user.create({ data: { ...t, email: 'owner@t.ng', fullName: 'Owner', role: 'OWNER', passwordHash } });
    const pharmacist = await tx.user.create({ data: { ...t, email: 'pharm@t.ng', fullName: 'Pharm Tunde', role: 'PHARMACIST', passwordHash, locationId: branch.id } });
    await tx.user.create({ data: { ...t, email: 'cashier@t.ng', fullName: 'Cashier', role: 'CASHIER', passwordHash, locationId: branch.id } });
    await tx.user.create({ data: { ...t, email: 'store@t.ng', fullName: 'Store', role: 'STOREKEEPER', passwordHash, locationId: branch.id } });
    for (const [productId, quantity] of [[coartem.id, 480], [amoxil.id, 100], [glucometer.id, 5]] as const) {
      const b = await tx.batch.create({ data: { ...t, productId, batchNumber: `B-${quantity}`, expiryDate: new Date(`${addDays(lagosToday(), 400)}T00:00:00Z`) } });
      await applyMovement(tx, { ...t, productId, batchId: b.id, locationId: branch.id, kind: 'RECEIPT', quantity, userId: owner.id });
    }
    return { branch: branch.id, other: other.id, coartem: coartem.id, amoxil: amoxil.id, glucometer: glucometer.id, pharmacistId: pharmacist.id };
  });
  return {
    tenantId: tenant.id, slug, ...ids,
    owner: await token(slug, 'owner@t.ng'), cashier: await token(slug, 'cashier@t.ng'),
    pharmacist: await token(slug, 'pharm@t.ng'), store: await token(slug, 'store@t.ng'),
  };
}

const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, tok: string, payload?: object | Buffer, headers: Record<string, string> = {}) =>
  app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${tok}`, ...headers }, payload });

const sale = (f: Fixture, lines: { productId: string; quantity: number; prescriptionId?: string; bypassPrescription?: boolean; bypassReason?: string }[], payKobo: number | null, extra: object = {}) => ({
  id: randomUUID(), locationId: f.branch, lines, payments: payKobo === null ? [] : [{ method: 'CASH', amountKobo: String(payKobo) }], ...extra,
});

const rxBody = (f: Fixture, phone: string, extra: object = {}) => ({
  id: randomUUID(), locationId: f.branch, customer: { phone, fullName: 'Ada Obi' }, kind: 'UPLOAD',
  prescriber: 'Dr Bello', facility: 'Ikeja Clinic', validUntil: addDays(lagosToday(), 30), productIds: [f.amoxil], ...extra,
});

const code = (c: object) => ({ kind: 'PERCENT', percentBps: 1000, ...c });

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = app.get(PrismaService);
});

afterAll(async () => {
  await app?.close();
});

describe('customers', () => {
  it('signs a customer up once by phone number, however it is written, and finds them from any branch', async () => {
    const f = await fixture();
    const made = await call('POST', '/customers', f.cashier, { phone: '0803 123 4567', fullName: 'Ada Obi' });
    expect(made.statusCode).toBe(201);
    expect(made.json()).toMatchObject({ phone: '+2348031234567', fullName: 'Ada Obi', pointsBalance: 0 });
    expect((await call('POST', '/customers', f.owner, { phone: '+234 803 123 4567', fullName: 'Someone Else' })).statusCode).toBe(409);
    expect((await call('POST', '/customers', f.cashier, { phone: '12345', fullName: 'X Y' })).statusCode).toBe(400);
    expect((await call('GET', '/customers/lookup?phone=2348031234567', f.owner)).json()).toMatchObject({ fullName: 'Ada Obi' });
    expect((await call('GET', '/customers/lookup?phone=08099999999', f.cashier)).json()).toBeNull();
    expect((await call('GET', '/customers?search=0803123', f.cashier)).json()).toHaveLength(1);
    expect((await call('GET', '/customers?search=ada', f.cashier)).json()).toHaveLength(1);
    expect((await call('GET', '/customers', f.store)).statusCode).toBe(403);
  });

  it('keeps each chain’s customers to itself', async () => {
    const a = await fixture();
    const b = await fixture();
    await call('POST', '/customers', a.cashier, { phone: '08031234567', fullName: 'Ada Obi' });
    expect((await call('GET', '/customers/lookup?phone=08031234567', b.cashier)).json()).toBeNull();
    // The same number can be a customer of both chains.
    expect((await call('POST', '/customers', b.cashier, { phone: '08031234567', fullName: 'Ada at B' })).statusCode).toBe(201);
  });

  it('signs up a first-timer during a sale, earns points and shows the history', async () => {
    const f = await fixture();
    const walkIn = await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.coartem, quantity: 24 }], 450000));
    expect(walkIn.json()).toMatchObject({ customer: null, pointsEarned: 0, pointsBalance: null });
    expect((await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.coartem, quantity: 24 }], 450000, { customer: { phone: '08031234567' } }))).json().message).toMatch(/add the customer’s name/);
    const first = await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.coartem, quantity: 30 }], 600000, { customer: { phone: '08031234567', fullName: 'Ada Obi' } }));
    expect(first.statusCode).toBe(201);
    // ₦5,625 paid: 56 points at 1 point per ₦100
    expect(first.json()).toMatchObject({ customer: { phone: '+2348031234567', fullName: 'Ada Obi' }, pointsEarned: 56, pointsBalance: 56 });
    // Next time the phone number is enough, and the name on file stays.
    const again = await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.coartem, quantity: 24 }], 450000, { customer: { phone: '0803-123-4567', fullName: 'Typo Name' } }));
    expect(again.json()).toMatchObject({ customer: { fullName: 'Ada Obi' }, pointsEarned: 45, pointsBalance: 101 });
    const id = first.json().customer.id;
    const history = (await call('GET', `/customers/${id}`, f.cashier)).json();
    expect(history).toMatchObject({ visits: 2, spentKobo: '1012500', pointsBalance: 101, firstLocationName: 'Ikeja Branch' });
    expect(history.sales[0].lines[0]).toMatchObject({ productName: 'Coartem', batchNumber: 'B-480' });
    expect(history.points.map((p: { points: number }) => p.points)).toEqual([45, 56]);
  });
});

describe('prescriptions', () => {
  it('asks for a prescription on a prescription-only item, takes the upload, then sells it', async () => {
    const f = await fixture();
    const line = { productId: f.amoxil, quantity: 10 };
    const customer = { customer: { phone: '08031234567', fullName: 'Ada Obi' } };
    expect((await call('POST', '/sales', f.cashier, sale(f, [line], 200000, customer))).json().message).toMatch(/needs a prescription: upload it, or choose to sell without one/);

    // A cashier can upload one on their own; a pharmacist who confirms it needs the right password.
    const own = await call('POST', '/prescriptions', f.cashier, rxBody(f, '08031234567'));
    expect(own.json()).toMatchObject({ approvedByName: 'Cashier', recordedByName: 'Cashier' });
    expect((await call('POST', '/prescriptions', f.cashier, rxBody(f, '08031234567', { approval: { pharmacistId: f.pharmacistId, password: 'wrong' } }))).statusCode).toBe(401);
    // Recording a sale without one is for pharmacists; cashiers bypass at the till instead.
    expect((await call('POST', '/prescriptions', f.cashier, rxBody(f, '08031234567', { kind: 'OVERRIDE', validUntil: lagosToday(), overrideReason: 'Known patient, repeat' }))).statusCode).toBe(403);
    const body = rxBody(f, '08031234567', { approval: { pharmacistId: f.pharmacistId, password: 'Test@2026!' } });
    const rx = await call('POST', '/prescriptions', f.cashier, body);
    expect(rx.statusCode).toBe(201);
    expect(rx.json()).toMatchObject({ approvedByName: 'Pharm Tunde', recordedByName: 'Cashier', hasFile: false, productNames: ['Amoxil 500mg'] });
    // Sent twice (a till retrying): stored once.
    expect((await call('POST', '/prescriptions', f.cashier, body)).json().id).toBe(body.id);

    // The image has to arrive first.
    const withRx = sale(f, [{ ...line, prescriptionId: body.id }], 200000, customer);
    expect((await call('POST', '/sales', f.cashier, withRx)).json().message).toMatch(/image .* has not arrived/);
    expect((await call('PUT', `/prescriptions/${body.id}/file`, f.cashier, Buffer.from('not an image'), { 'content-type': 'image/jpeg' })).statusCode).toBe(400);
    expect((await call('PUT', `/prescriptions/${body.id}/file`, f.cashier, JPEG, { 'content-type': 'image/jpeg' })).statusCode).toBe(200);
    expect((await call('PUT', `/prescriptions/${body.id}/file`, f.cashier, JPEG, { 'content-type': 'image/jpeg' })).statusCode).toBe(200);
    const sold = await call('POST', '/sales', f.cashier, withRx);
    expect(sold.statusCode).toBe(201);
    expect(sold.json().lines[0].prescriptionId).toBe(body.id);

    // Reused for a repeat, but not for someone else.
    expect((await call('POST', '/sales', f.cashier, sale(f, [{ ...line, prescriptionId: body.id }], 200000, customer))).statusCode).toBe(201);
    expect((await call('POST', '/sales', f.cashier, sale(f, [{ ...line, prescriptionId: body.id }], 200000, { customer: { phone: '08039999999', fullName: 'Other Person' } }))).json().message).toMatch(/not on file for this customer/);

    // The people who serve customers can look at it; the storekeeper can't.
    expect((await call('GET', `/prescriptions/${body.id}/file`, f.store)).statusCode).toBe(403);
    expect((await call('GET', `/prescriptions/${body.id}/file`, f.cashier)).statusCode).toBe(200);
    const file = await call('GET', `/prescriptions/${body.id}/file`, f.pharmacist);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/jpeg');
    expect(file.rawPayload.equals(JPEG)).toBe(true);
    const lookup = (await call('GET', '/customers/lookup?phone=08031234567', f.cashier)).json();
    // The one the cashier uploaded first, and the one the pharmacist confirmed.
    expect(lookup.prescriptions).toHaveLength(2);
  });

  it('lets the cashier sell without a prescription after the warning, and marks it in the history', async () => {
    const f = await fixture();
    const walkIn = await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.amoxil, quantity: 10, bypassPrescription: true }], 200000));
    expect(walkIn.statusCode).toBe(201);
    expect(walkIn.json().lines[0]).toMatchObject({ prescriptionBypassed: true, bypassReason: null, prescriptionId: null });
    const s = await call('POST', '/sales', f.cashier, sale(f, [
      { productId: f.amoxil, quantity: 10, bypassPrescription: true, bypassReason: 'Customer will bring it tomorrow' },
      { productId: f.coartem, quantity: 24, bypassPrescription: true },
    ], 650000, { customer: { phone: '08031234567', fullName: 'Ada Obi' } }));
    expect(s.statusCode).toBe(201);
    // Only the prescription-only line carries the mark.
    const mark = (id: string) => s.json().lines.find((l: { productId: string }) => l.productId === id).prescriptionBypassed;
    expect([mark(f.amoxil), mark(f.coartem)]).toEqual([true, false]);
    const history = (await call('GET', `/customers/${s.json().customer.id}`, f.cashier)).json();
    expect(history.sales[0].lines.find((l: { productName: string }) => l.productName === 'Amoxil 500mg'))
      .toMatchObject({ prescriptionBypassed: true, bypassReason: 'Customer will bring it tomorrow' });
    // Not both at once.
    expect((await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.amoxil, quantity: 10, bypassPrescription: true, prescriptionId: randomUUID() }], 200000))).statusCode).toBe(400);
  });

  it('lets a pharmacist sell without a prescription for today only, with a written reason', async () => {
    const f = await fixture();
    const base = rxBody(f, '08031234567', { kind: 'OVERRIDE', validUntil: lagosToday() });
    expect((await call('POST', '/prescriptions', f.pharmacist, { ...base, overrideReason: 'short' })).statusCode).toBe(400);
    expect((await call('POST', '/prescriptions', f.pharmacist, { ...base, validUntil: addDays(lagosToday(), 5), overrideReason: 'Known patient, repeat of last month' })).statusCode).toBe(400);
    const ok = await call('POST', '/prescriptions', f.pharmacist, { ...base, overrideReason: 'Known patient, repeat of last month' });
    expect(ok.json()).toMatchObject({ kind: 'OVERRIDE', approvedByName: 'Pharm Tunde' });
    const s = await call('POST', '/sales', f.pharmacist, sale(f, [{ productId: f.amoxil, quantity: 10, prescriptionId: base.id }], 200000, { customer: { phone: '08031234567' } }));
    expect(s.statusCode).toBe(201);
    // A prescription only covers prescription-only products.
    expect((await call('POST', '/prescriptions', f.pharmacist, rxBody(f, '08031234567', { productIds: [f.coartem] }))).statusCode).toBe(400);
  });
});

describe('discount codes and points', () => {
  it('takes a code off before VAT and records its use, within its limits', async () => {
    const f = await fixture();
    expect((await call('POST', '/discount-codes', f.owner, code({ code: 'save10', maxUsesPerCustomer: 1 }))).statusCode).toBe(201);
    expect((await call('POST', '/discount-codes', f.owner, code({ code: 'SAVE10' }))).statusCode).toBe(409);
    expect((await call('POST', '/discount-codes', f.cashier, code({ code: 'NOPE10' }))).statusCode).toBe(403);
    const lines = [{ productId: f.glucometer, quantity: 1 }];
    expect((await call('POST', '/sales', f.cashier, sale(f, lines, 2000000, { discountCode: 'SAVE10' }))).json().message).toMatch(/needs the customer’s phone/);
    const ada = { customer: { phone: '08031234567', fullName: 'Ada Obi' } };
    // ₦10,000 less 10% = ₦9,000, plus 7.5% VAT = ₦9,675
    const s = await call('POST', '/sales', f.cashier, sale(f, lines, 967500, { ...ada, discountCode: 'save10' }));
    expect(s.json()).toMatchObject({ grossKobo: '1000000', discountCode: 'SAVE10', discountKobo: '100000', subtotalKobo: '900000', vatKobo: '67500', totalKobo: '967500' });
    expect((await call('POST', '/sales', f.cashier, sale(f, lines, 2000000, { ...ada, discountCode: 'SAVE10' }))).json().message).toMatch(/already used SAVE10/);
    const check = (await call('GET', `/discount-codes/check?code=save10&locationId=${f.branch}&phone=08031234567`, f.cashier)).json();
    expect(check).toMatchObject({ ok: false });
    const listed = (await call('GET', '/discount-codes', f.owner)).json();
    expect(listed[0]).toMatchObject({ code: 'SAVE10', uses: 1, discountGivenKobo: '100000', limited: true });
  });

  it('honours product, branch, date and spend rules, and total uses', async () => {
    const f = await fixture();
    await call('POST', '/discount-codes/bulk', f.owner, {
      codes: [
        code({ code: 'MALARIA15', percentBps: 1500, productIds: [f.coartem] }),
        code({ code: 'LEKKIONLY', locationIds: [f.other] }),
        code({ code: 'OLDCODE', endsOn: addDays(lagosToday(), -1), startsOn: addDays(lagosToday(), -10) }),
        { code: 'BIGSPEND', kind: 'FIXED', amountKobo: '50000', minSpendKobo: '500000' },
        { code: 'ONCEONLY', kind: 'FIXED', amountKobo: '10000', maxUses: 1 },
      ],
    });
    expect((await call('POST', '/discount-codes/bulk', f.owner, { codes: [code({ code: 'MALARIA15' })] })).json().message).toMatch(/already exist: MALARIA15/);
    expect((await call('POST', '/discount-codes/bulk', f.owner, { codes: [code({ code: 'TWICE' }), code({ code: 'twice' })] })).json().message).toMatch(/more than once: TWICE/);

    // Coartem ₦4,500 takes 15% (₦675); the glucometer is not covered.
    const mixed = [{ productId: f.coartem, quantity: 24 }, { productId: f.glucometer, quantity: 1 }];
    const s = (await call('POST', '/sales', f.cashier, sale(f, mixed, 2000000, { discountCode: 'MALARIA15' }))).json();
    expect(s).toMatchObject({ discountKobo: '67500', subtotalKobo: '1382500', vatKobo: '75000' });
    expect(s.lines.find((l: { productId: string }) => l.productId === f.glucometer).discountKobo).toBe('0');
    expect((await call('POST', '/sales', f.cashier, sale(f, mixed, 2000000, { discountCode: 'LEKKIONLY' }))).json().message).toMatch(/this branch/);
    expect((await call('POST', '/sales', f.cashier, sale(f, mixed, 2000000, { discountCode: 'OLDCODE' }))).json().message).toMatch(/ended/);
    expect((await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.coartem, quantity: 6 }], 2000000, { discountCode: 'BIGSPEND' }))).json().message).toMatch(/at least ₦5,000.00/);
    expect((await call('POST', '/sales', f.cashier, sale(f, mixed, 2000000, { discountCode: 'ONCEONLY' }))).statusCode).toBe(201);
    expect((await call('POST', '/sales', f.cashier, sale(f, mixed, 2000000, { discountCode: 'ONCEONLY' }))).json().message).toMatch(/used up/);
    expect((await call('POST', '/sales', f.cashier, sale(f, mixed, 2000000, { discountCode: 'NOSUCH' }))).json().message).toMatch(/not a code we know/);
    // Switched off by the owner
    const id = (await call('GET', '/discount-codes', f.owner)).json().find((c: { code: string }) => c.code === 'BIGSPEND').id;
    await call('PATCH', `/discount-codes/${id}`, f.owner, { active: false });
    expect((await call('GET', `/till/loyalty?locationId=${f.branch}`, f.cashier)).json().codes.map((c: { code: string }) => c.code)).toEqual(['MALARIA15', 'ONCEONLY']);
  });

  it('spends points as money off, never more than the customer has, one spend at a time', async () => {
    const f = await fixture();
    const ada = { customer: { phone: '08031234567', fullName: 'Ada Obi' } };
    const made = (await call('POST', '/customers', f.cashier, { phone: '08031234567', fullName: 'Ada Obi' })).json();
    expect((await call('POST', `/customers/${made.id}/points`, f.cashier, { points: 800, note: 'Welcome' })).statusCode).toBe(403);
    expect((await call('POST', `/customers/${made.id}/points`, f.owner, { points: 800, note: 'Welcome' })).json()).toEqual({ pointsBalance: 800 });
    const lines = [{ productId: f.coartem, quantity: 24 }];
    expect((await call('POST', '/sales', f.cashier, sale(f, lines, 450000, { ...ada, redeemPoints: 100 }))).json().message).toMatch(/At least 500 points/);
    expect((await call('POST', '/sales', f.cashier, sale(f, lines, 450000, { ...ada, redeemPoints: 900 }))).json().message).toMatch(/only 800 points/);
    expect((await call('POST', '/sales', f.cashier, sale(f, lines, 450000, { redeemPoints: 600 }))).json().message).toMatch(/phone number/);

    // Two tills try to spend the same 600 of 800 points at once: one wins.
    const [a, b] = await Promise.all([
      call('POST', '/sales', f.cashier, sale(f, lines, 390000, { ...ada, redeemPoints: 600 })),
      call('POST', '/sales', f.owner, sale(f, lines, 390000, { ...ada, redeemPoints: 600 })),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    const won = (a.statusCode === 201 ? a : b).json();
    // ₦4,500 less ₦600 = ₦3,900 paid; 39 points earned on what was paid
    expect(won).toMatchObject({ pointsRedeemed: 600, pointsKobo: '60000', totalKobo: '390000', pointsEarned: 39, pointsBalance: 239 });

    // A sale fully paid with points needs no payment.
    await call('POST', `/customers/${made.id}/points`, f.owner, { points: 5000, note: 'Goodwill' });
    const free = await call('POST', '/sales', f.cashier, sale(f, [{ productId: f.coartem, quantity: 12 }], null, { ...ada, redeemPoints: 2250 }));
    expect(free.json()).toMatchObject({ totalKobo: '0', payments: [], pointsEarned: 0 });

    // The points ledger is a record: never changed.
    await expect(prisma.withTenant(f.tenantId, (tx) => tx.$executeRawUnsafe('UPDATE loyalty_entries SET points = 99999'))).rejects.toThrow(/permission denied/);
  });

  it('lets the owner set the loyalty rules, including leaving prescription items out', async () => {
    const f = await fixture();
    expect((await call('PUT', '/loyalty/settings', f.cashier, { earnEveryKobo: '5000', pointValueKobo: '100', minRedeemPoints: 0, prescriptionItemsEligible: false })).statusCode).toBe(403);
    const saved = await call('PUT', '/loyalty/settings', f.owner, { earnEveryKobo: '5000', pointValueKobo: '100', minRedeemPoints: 0, prescriptionItemsEligible: false });
    expect(saved.json()).toMatchObject({ earnEveryKobo: '5000', prescriptionItemsEligible: false });
    const rx = rxBody(f, '08031234567');
    await call('POST', '/prescriptions', f.pharmacist, rx);
    await call('PUT', `/prescriptions/${rx.id}/file`, f.pharmacist, JPEG, { 'content-type': 'image/jpeg' });
    await call('POST', '/discount-codes', f.owner, code({ code: 'ALL10' }));
    // Coartem ₦4,500 + Amoxil ₦2,000: the code and the points only see the Coartem.
    const s = (await call('POST', '/sales', f.pharmacist, sale(f, [{ productId: f.coartem, quantity: 24 }, { productId: f.amoxil, quantity: 10, prescriptionId: rx.id }], 1000000, { customer: { phone: '08031234567' }, discountCode: 'ALL10' }))).json();
    expect(s).toMatchObject({ discountKobo: '45000', totalKobo: '605000', pointsEarned: 81 });
  });
});

describe('demo data', () => {
  it('loads customers, points, codes and a prescription on file once', async () => {
    await seedDemo(prisma, 'Demo@2026!');
    await seedDemoStock(prisma);
    expect(['created', 'exists']).toContain(await seedDemoLoyalty(prisma));
    expect(await seedDemoLoyalty(prisma)).toBe('exists');
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { slug: 'demo-pharmacy' } });
    const counts = await prisma.withTenant(tenant.id, async (tx) => ({
      customers: await tx.customer.count(), codes: await tx.discountCode.count(), rx: await tx.prescription.count({ where: { fileMime: 'application/pdf' } }),
      pharmacists: await tx.user.count({ where: { role: 'PHARMACIST' } }),
    }));
    expect(counts.customers).toBeGreaterThanOrEqual(DEMO_CUSTOMERS.length);
    expect(counts.codes).toBeGreaterThanOrEqual(5);
    expect(counts.rx).toBeGreaterThanOrEqual(1);
    expect(counts.pharmacists).toBeGreaterThanOrEqual(2);
  });
});
