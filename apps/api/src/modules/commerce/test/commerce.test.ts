import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { AddressDto, AvailabilityRow, CatalogueRow, ChannelPrice, ReservationDto } from '@pharmaplex/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../bootstrap';
import { loadConfig } from '../../../config';
import { PrismaService } from '../../../prisma/prisma.service';
import { resetDemo } from '../../../seed/reset-demo';
import { DEMO_TENANT_SLUG } from '../../../seed/seed-demo';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let prisma: PrismaService;
let tenantId: string;
let owner: string;
let cashier: string;
let store: string;
let ikejaId: string;

async function token(email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { tenant: DEMO_TENANT_SLUG, email: `${email}@demo.pharmaplex.ng`, password: 'Demo@2026!' },
  });
  return (res.json() as { accessToken: string }).accessToken;
}
const call = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  auth: string | null,
  payload?: object,
) => app.inject({ method, url, payload, headers: auth ? { authorization: `Bearer ${auth}` } : {} });
const data = <T>(res: { json(): unknown }) => (res.json() as { data: T }).data;
const errorCode = (res: { json(): unknown }) => (res.json() as { error: { code: string } }).error.code;

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = app.get(PrismaService);
  await resetDemo(prisma, 'Demo@2026!');
  tenantId = (await prisma.tenant.findUniqueOrThrow({ where: { slug: DEMO_TENANT_SLUG } })).id;
  ikejaId = (
    await prisma.withTenant(tenantId, (tx) => tx.location.findFirstOrThrow({ where: { name: 'Ikeja Branch' } }))
  ).id;
  [owner, cashier, store] = await Promise.all([token('owner'), token('cashier'), token('store')]);
}, 180_000);

afterAll(async () => {
  // Leave the demo as other test files expect it
  await prisma?.user.deleteMany({ where: { email: 'books@demo.pharmaplex.ng' } });
  await app?.close();
});

const me = async (auth: string) =>
  (await call('GET', '/api/auth/me', auth)).json() as {
    permissions: string[];
    roleName: string;
    locationId: string | null;
  };

describe('new roles', () => {
  it('gives the accountant, commercial manager and courier their own functions, across every branch', async () => {
    const accountant = await me(await token('accountant'));
    expect(accountant.roleName).toBe('Accountant');
    expect(accountant.locationId).toBeNull();
    expect(accountant.permissions).toEqual(
      expect.arrayContaining(['credit.manage', 'payments.reconcile', 'sales.view']),
    );
    expect(accountant.permissions).not.toContain('till.sell');

    const commercial = await me(await token('commercial'));
    expect(commercial.roleName).toBe('Commercial manager');
    expect(commercial.permissions).toEqual(
      expect.arrayContaining(['wholesale.orders.approve', 'wholesale.accounts.manage', 'commerce.catalogue.manage']),
    );
    expect(commercial.permissions).not.toContain('credit.manage');

    const courier = await me(await token('courier'));
    expect(courier.permissions).toEqual(['deliveries.run']);
  });

  it('lets the owner add an accountant with no home branch', async () => {
    const res = await call('POST', '/api/v1/users', owner, {
      email: 'books@demo.pharmaplex.ng',
      fullName: 'Ruth Collins',
      password: 'Books@2026!',
      role: 'builtin:ACCOUNTANT',
      locationId: null,
    });
    expect(res.statusCode).toBe(201);
  });
});

describe('online catalogue', () => {
  it('lists the demo online and to wholesale buyers, with controlled lines and wholesale prices', async () => {
    const rows = data<CatalogueRow[]>(await call('GET', '/api/v1/commerce/catalogue?q=tramadol', owner));
    expect(rows[0]).toMatchObject({
      drugClass: 'CONTROLLED',
      listedRetail: true,
      listedWholesale: true,
      wholesaleMinPacks: 5,
    });
    expect(BigInt(rows[0]!.wholesalePriceKobo!)).toBeLessThan(BigInt(rows[0]!.packPriceKobo));
    expect((await call('GET', '/api/v1/commerce/catalogue', cashier)).statusCode).toBe(403);
  });

  it('switches a product per channel, keeps the prescription flag in step and never lists internal-only stock', async () => {
    const [p] = data<CatalogueRow[]>(await call('GET', '/api/v1/commerce/catalogue?q=paracetamol', owner));
    const id = p!.id;
    expect(p!.drugClass).toBe('OTC');

    expect((await call('PATCH', `/api/v1/commerce/catalogue/${id}`, owner, { drugClass: 'POM' })).statusCode).toBe(204);
    const product = await prisma.withTenant(tenantId, (tx) => tx.product.findUniqueOrThrow({ where: { id } }));
    expect(product.prescriptionOnly).toBe(true);

    await call('PATCH', `/api/v1/commerce/catalogue/${id}`, owner, { salesChannel: 'INTERNAL_ONLY' });
    let row = data<CatalogueRow[]>(await call('GET', '/api/v1/commerce/catalogue?q=paracetamol', owner)).find(
      (r) => r.id === id,
    )!;
    expect(row).toMatchObject({ visibleOnline: false, visibleWholesale: false, listedRetail: false });

    const bad = await call('PATCH', `/api/v1/commerce/catalogue/${id}`, owner, {
      salesChannel: 'INTERNAL_ONLY',
      visibleOnline: true,
    });
    expect(bad.statusCode).toBe(400);

    await call('POST', '/api/v1/commerce/catalogue/bulk', owner, {
      productIds: [id],
      change: { salesChannel: 'RETAIL', visibleOnline: true, visibleWholesale: true, drugClass: 'OTC' },
    });
    row = data<CatalogueRow[]>(await call('GET', '/api/v1/commerce/catalogue?q=paracetamol', owner)).find(
      (r) => r.id === id,
    )!;
    expect(row).toMatchObject({ listedRetail: true, listedWholesale: false, drugClass: 'OTC' });
    const after = await prisma.withTenant(tenantId, (tx) => tx.product.findUniqueOrThrow({ where: { id } }));
    expect(after.prescriptionOnly).toBe(false);
  });

  it('prices each channel from its base list, or the pack price', async () => {
    const [p] = data<CatalogueRow[]>(await call('GET', '/api/v1/commerce/catalogue?q=amoxil', owner));
    const url = (c: string) => `/api/v1/commerce/prices/${c}?productIds=${p!.id}`;
    expect(data<ChannelPrice[]>(await call('GET', url('retail'), owner))[0]).toMatchObject({
      source: 'PACK_PRICE',
      packPriceKobo: p!.packPriceKobo,
    });
    expect(data<ChannelPrice[]>(await call('GET', url('wholesale'), owner))[0]).toMatchObject({
      source: 'BASE_LIST',
      minPacks: 5,
    });

    expect(
      (await call('PUT', `/api/v1/commerce/prices/retail/${p!.id}`, owner, { packPriceKobo: '999', minPacks: 2 }))
        .statusCode,
    ).toBe(400);
    expect(
      (await call('PUT', `/api/v1/commerce/prices/retail/${p!.id}`, owner, { packPriceKobo: '999' })).statusCode,
    ).toBe(204);
    expect(data<ChannelPrice[]>(await call('GET', url('retail'), owner))[0]).toMatchObject({
      source: 'BASE_LIST',
      packPriceKobo: '999',
    });
    await call('DELETE', `/api/v1/commerce/prices/retail/${p!.id}`, owner);
    expect(data<ChannelPrice[]>(await call('GET', url('retail'), owner))[0]!.source).toBe('PACK_PRICE');
  });

  it('keeps the online prescription modes in Settings', async () => {
    const res = await call('PATCH', '/api/v1/commerce/settings', owner, {
      onlineRxMode: 'SEMI_STRICT',
      wholesaleRxMode: 'STRICT',
      reservationHoldMinutes: 20,
    });
    expect(data(res)).toEqual({ onlineRxMode: 'SEMI_STRICT', wholesaleRxMode: 'STRICT', reservationHoldMinutes: 20 });
    expect((await call('GET', '/api/v1/commerce/settings', cashier)).statusCode).toBe(403);
  });
});

describe('stock reservations', () => {
  let productId: string;
  const avail = async () =>
    data<AvailabilityRow[]>(
      await call('GET', `/api/v1/reservations/availability?locationId=${ikejaId}&productIds=${productId}`, owner),
    )[0]!;

  beforeAll(async () => {
    const level = await prisma.withTenant(tenantId, (tx) =>
      tx.stockLevel.findFirstOrThrow({
        where: { locationId: ikejaId, quantity: { gt: 20 } },
        orderBy: { quantity: 'asc' },
      }),
    );
    productId = level.productId;
  });

  it('holds stock, takes it out of what can be sold, and gives it back on release', async () => {
    const before = await avail();
    expect(before.reserved).toBe(0);
    expect(before.available).toBe(before.onHand);

    const tooMany = await call('POST', '/api/v1/reservations', owner, {
      locationId: ikejaId,
      sourceRef: 'basket-1',
      lines: [{ productId, quantity: before.available + 1 }],
    });
    expect(tooMany.statusCode).toBe(409);
    expect(errorCode(tooMany)).toBe('INSUFFICIENT_STOCK');

    const held = data<ReservationDto>(
      await call('POST', '/api/v1/reservations', owner, {
        locationId: ikejaId,
        sourceRef: 'basket-1',
        lines: [{ productId, quantity: 3 }],
      }),
    );
    expect(held.state).toBe('HELD');
    expect(new Date(held.expiresAt!).getTime() - Date.now()).toBeGreaterThan(19 * 60_000); // 20 minutes, from Settings
    expect((await avail()).available).toBe(before.available - 3);

    const firm = data<ReservationDto>(await call('POST', `/api/v1/reservations/${held.id}/firm`, owner));
    expect(firm).toMatchObject({ state: 'FIRM', expiresAt: null });
    expect((await call('POST', `/api/v1/reservations/${held.id}/firm`, owner)).statusCode).toBe(409);

    const released = data<ReservationDto>(
      await call('POST', `/api/v1/reservations/${held.id}/release`, owner, { reason: 'CANCELLED' }),
    );
    expect(released).toMatchObject({ state: 'RELEASED', releasedReason: 'CANCELLED' });
    expect((await avail()).available).toBe(before.available);
  });

  it('stops counting a hold once it expires', async () => {
    const before = await avail();
    const held = data<ReservationDto>(
      await call('POST', '/api/v1/reservations', owner, {
        locationId: ikejaId,
        sourceRef: 'basket-2',
        lines: [{ productId, quantity: 2 }],
      }),
    );
    await prisma.$executeRaw`UPDATE inventory.stock_reservations SET expires_at = now() - interval '1 minute' WHERE id = ${held.id}::uuid`;
    expect((await avail()).available).toBe(before.available);
    const list = data<ReservationDto[]>(await call('GET', '/api/v1/reservations?sourceRef=basket-2', owner));
    expect(list[0]!.state).toBe('EXPIRED');
    expect((await call('POST', `/api/v1/reservations/${held.id}/firm`, owner)).statusCode).toBe(409);
  });

  it('never lets two baskets take the same last packs', async () => {
    const { available } = await avail();
    const hold = (ref: string) =>
      call('POST', '/api/v1/reservations', owner, {
        locationId: ikejaId,
        sourceRef: ref,
        lines: [{ productId, quantity: available }],
      });
    const results = await Promise.all([hold('race-a'), hold('race-b')]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect((await avail()).available).toBe(0);
  });

  it('keeps branch staff to their own branch, and the till cashier out', async () => {
    const body = { locationId: ikejaId, sourceRef: 'x', lines: [{ productId, quantity: 1 }] };
    expect((await call('POST', '/api/v1/reservations', cashier, body)).statusCode).toBe(403);
    // The storekeeper works at the warehouse
    expect((await call('POST', '/api/v1/reservations', store, body)).statusCode).toBe(403);
  });
});

describe('customers: names, addresses and one-time codes', () => {
  let customerId: string;

  it('takes first and last names, and splits older full names', async () => {
    const res = await call('POST', '/api/customers', cashier, {
      phone: '0803 555 0101',
      firstName: 'Mary Ann',
      lastName: 'Smith',
    });
    const c = res.json() as { id: string; fullName: string; firstName: string; lastName: string };
    expect(c).toMatchObject({ fullName: 'Mary Ann Smith', firstName: 'Mary Ann', lastName: 'Smith' });
    customerId = c.id;
    const legacy = (
      await call('POST', '/api/customers', cashier, { phone: '0803 555 0102', fullName: 'Peter Lloyd Jones' })
    ).json();
    expect(legacy).toMatchObject({ firstName: 'Peter', lastName: 'Lloyd Jones' });
    // Changing the email leaves a two-word first name alone
    const edited = (await call('PATCH', `/api/customers/${customerId}`, owner, { email: 'mary@example.com' })).json();
    expect(edited).toMatchObject({ firstName: 'Mary Ann', lastName: 'Smith' });
  });

  it('keeps one default address per kind', async () => {
    const url = `/api/v1/customers/${customerId}/addresses`;
    const home = data<AddressDto>(
      await call('POST', url, cashier, {
        line1: '45 Allen Avenue',
        area: 'Ikeja',
        state: 'Lagos',
        geoLat: 6.6018,
        geoLng: 3.3515,
      }),
    );
    expect(home).toMatchObject({ purpose: 'HOME', isDefault: true, geoLat: 6.6018 });
    const second = data<AddressDto>(
      await call('POST', url, cashier, { line1: '8 Admiralty Way', state: 'Lagos', isDefault: true }),
    );
    expect(second.isDefault).toBe(true);
    let list = data<AddressDto[]>(await call('GET', url, cashier));
    expect(list.filter((a) => a.isDefault).map((a) => a.id)).toEqual([second.id]);

    expect(
      (await call('POST', url, cashier, { line1: 'Hotel', state: 'Lagos', purpose: 'TEMPORARY' })).statusCode,
    ).toBe(422);
    expect((await call('POST', url, cashier, { line1: 'Somewhere 1', state: 'Lagos', geoLat: 6.5 })).statusCode).toBe(
      422,
    );

    expect((await call('DELETE', `${url}/${second.id}`, owner)).statusCode).toBe(204);
    list = data<AddressDto[]>(await call('GET', url, cashier));
    expect(list.map((a) => a.id)).toEqual([home.id]);
  });

  it('signs a shopper in with a one-time code, counting wrong tries', async () => {
    const req = await call('POST', '/api/v1/otp/request', null, {
      tenant: DEMO_TENANT_SLUG,
      phone: '0803 555 0101',
      purpose: 'SIGN_IN',
    });
    expect(req.statusCode).toBe(201);
    const { challengeId, devCode } = data<{ challengeId: string; devCode: string }>(req);
    expect(devCode).toMatch(/^\d{6}$/);
    const stored = await prisma.otpChallenge.findUniqueOrThrow({ where: { id: challengeId } });
    expect(stored.codeHash).not.toContain(devCode);

    const wrong = devCode === '000000' ? '111111' : '000000';
    const bad = await call('POST', '/api/v1/otp/verify', null, { tenant: DEMO_TENANT_SLUG, challengeId, code: wrong });
    expect(bad.statusCode).toBe(400);
    expect((await prisma.otpChallenge.findUniqueOrThrow({ where: { id: challengeId } })).attemptsLeft).toBe(4);

    const ok = await call('POST', '/api/v1/otp/verify', null, { tenant: DEMO_TENANT_SLUG, challengeId, code: devCode });
    expect(data(ok)).toEqual({ phone: '+2348035550101', purpose: 'SIGN_IN', customerId });
    const identity = await prisma.channelIdentity.findFirstOrThrow({ where: { login: '+2348035550101' } });
    expect(identity.verifiedAt).not.toBeNull();

    // A code works once
    const again = await call('POST', '/api/v1/otp/verify', null, {
      tenant: DEMO_TENANT_SLUG,
      challengeId,
      code: devCode,
    });
    expect(again.statusCode).toBe(400);
  });

  it('limits how many codes one phone can ask for', async () => {
    const ask = () =>
      call('POST', '/api/v1/otp/request', null, {
        tenant: DEMO_TENANT_SLUG,
        phone: '0803 555 0199',
        purpose: 'SIGN_UP',
      });
    for (let i = 0; i < 3; i++) expect((await ask()).statusCode).toBe(201);
    const limited = await ask();
    expect(limited.statusCode).toBe(429);
  });
});
