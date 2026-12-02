import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { categoryDtoSchema, locationAdminSchema, settingsSchema } from '@pharmaplex/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../bootstrap';
import { loadConfig } from '../../../config';
import { PrismaService } from '../../../prisma/prisma.service';
import { resetDemo } from '../../../seed/reset-demo';
import { DEMO_TENANT_SLUG } from '../../../seed/seed-demo';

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
const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, auth: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { authorization: `Bearer ${auth}` } });
const settings = async () => settingsSchema.parse((await call('GET', '/api/v1/settings', owner)).json().data);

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

/** One taxable product sold at the cashier's branch, paid with `method`. */
async function sell(method: string, taxBps = 750n) {
  const shift = (await call('GET', '/api/shifts/current', cashier)).json() as { id: string; locationId: string };
  const products = (await call('GET', `/api/till/products?locationId=${shift.locationId}`, cashier)).json() as {
    productId: string;
    packSize: number;
    packPriceKobo: string;
    vatExempt: boolean;
    prescriptionOnly: boolean;
    onHand: number;
  }[];
  const p = products.find((x) => !x.vatExempt && !x.prescriptionOnly && x.onHand >= x.packSize)!;
  return call('POST', '/api/sales', cashier, {
    id: randomUUID(),
    locationId: shift.locationId,
    shiftId: shift.id,
    lines: [{ productId: p.productId, quantity: p.packSize }],
    payments: [
      { method, amountKobo: String(BigInt(p.packPriceKobo) + (BigInt(p.packPriceKobo) * taxBps + 5000n) / 10000n) },
    ],
  });
}

describe('tax and payment methods', () => {
  it('uses the company tax rate and only the tenders switched on', async () => {
    const before = await settings();
    expect(before.taxRateBps).toBe(750);
    const mobileOff = await sell('MOBILE_MONEY');
    expect(mobileOff.statusCode).toBe(400);

    const methods = before.paymentMethods.map((m) =>
      m.method === 'MOBILE_MONEY' ? { ...m, enabled: true, label: 'M-Pesa' } : m,
    );
    expect(
      (
        await call('PATCH', '/api/v1/settings', owner, {
          ...before,
          taxName: 'Sales tax',
          taxRateBps: 1000,
          paymentMethods: methods,
        })
      ).statusCode,
    ).toBe(200);
    const me = (await call('GET', '/api/auth/me', cashier)).json();
    expect(me.tenant).toMatchObject({ taxName: 'Sales tax', taxRateBps: 1000 });
    expect(me.tenant.paymentMethods).toContainEqual({ method: 'MOBILE_MONEY', label: 'M-Pesa' });

    const res = await sell('MOBILE_MONEY', 1000n);
    expect(res.statusCode).toBe(201);
    const sale = res.json();
    expect(BigInt(sale.vatKobo)).toBe((BigInt(sale.subtotalKobo) * 1000n + 5000n) / 10000n);

    const noTenders = before.paymentMethods.map((m) => ({ ...m, enabled: false }));
    expect((await call('PATCH', '/api/v1/settings', owner, { ...before, paymentMethods: noTenders })).statusCode).toBe(
      422,
    );
    await call('PATCH', '/api/v1/settings', owner, before);
  });
});

describe('outlets and warehouses', () => {
  it('adds an outlet restocked from a warehouse, and closes only an empty location', async () => {
    const list = locationAdminSchema.array().parse((await call('GET', '/api/v1/locations', owner)).json().data);
    const warehouse = list.find((l) => l.kind === 'WAREHOUSE')!;
    expect(list.find((l) => l.name.startsWith('Ikeja'))!.suppliedById).toBe(warehouse.id);

    const created = await call('POST', '/api/v1/locations', owner, {
      name: 'Victoria Island Outlet',
      kind: 'BRANCH',
      city: 'Lagos',
      address: '1 Adeola Odeku St',
      suppliedById: warehouse.id,
    });
    expect(created.statusCode).toBe(201);
    const vi = locationAdminSchema.parse(created.json().data);
    expect(vi).toMatchObject({ suppliedByName: warehouse.name, active: true, stockUnits: 0 });
    expect(
      ((await call('GET', '/api/locations', cashier)).json() as { id: string }[]).some((l) => l.id === vi.id),
    ).toBe(true);

    const busy = await call('PATCH', `/api/v1/locations/${warehouse.id}`, owner, { ...warehouse, active: false });
    expect(busy.json().error.code).toBe('LOCATION_IN_USE');

    const closed = await call('PATCH', `/api/v1/locations/${vi.id}`, owner, { ...vi, active: false });
    expect(closed.json().data.active).toBe(false);
    expect(
      ((await call('GET', '/api/locations', cashier)).json() as { id: string }[]).some((l) => l.id === vi.id),
    ).toBe(false);
    expect(
      (await call('POST', '/api/v1/locations', cashier, { name: 'X Outlet', kind: 'BRANCH', city: 'Lagos' }))
        .statusCode,
    ).toBe(403);
  });
});

describe('categories', () => {
  it('adds, renames, merges and refuses to delete a category in use', async () => {
    const parse = (r: { json: () => { data: unknown } }) => categoryDtoSchema.array().parse(r.json().data);
    expect(
      parse(await call('POST', '/api/v1/categories', owner, { name: 'Baby care' })).some((c) => c.name === 'Baby care'),
    ).toBe(true);
    const allergy = parse(await call('GET', '/api/v1/categories', owner)).find((c) => c.name === 'Allergy')!;
    const renamed = parse(
      await call('POST', '/api/v1/categories/rename', owner, { from: 'Allergy', to: 'Allergy and hay fever' }),
    );
    expect(renamed.find((c) => c.name === 'Allergy and hay fever')!.productCount).toBe(allergy.productCount);
    const skin = renamed.find((c) => c.name === 'Skin')!;
    const merged = parse(
      await call('POST', '/api/v1/categories/rename', owner, { from: 'Allergy and hay fever', to: 'skin' }),
    );
    expect(merged.find((c) => c.name === 'Skin')!.productCount).toBe(skin.productCount + allergy.productCount);
    expect(merged.some((c) => c.name.startsWith('Allergy'))).toBe(false);
    expect((await call('DELETE', '/api/v1/categories/Skin', owner)).json().error.code).toBe('CATEGORY_IN_USE');
    expect(
      parse(await call('DELETE', '/api/v1/categories/Baby%20care', owner)).some((c) => c.name === 'Baby care'),
    ).toBe(false);
  });
});
