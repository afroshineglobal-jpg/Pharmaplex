import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type {
  AddressDto,
  OrderDto,
  RxQueueItem,
  ShopInfo,
  ShopProduct,
  ShopQuote,
  ShopSession,
} from '@pharmaplex/contracts';
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../bootstrap';
import { loadConfig } from '../../../config';
import { PrismaService } from '../../../prisma/prisma.service';
import { resetDemo } from '../../../seed/reset-demo';
import { DEMO_TENANT_SLUG, seedShopDemo } from '../../../seed/seed-demo';
import { ProviderHttp } from '../../integrations/http';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let prisma: PrismaService;
let tenantId: string;
let owner: string;
let manualId: string;
let lekkiId: string;
let ikejaId: string;
let gatewayAnswer: (url: string, body?: string) => unknown = () => ({});

const SHOP = `/api/v1/shop/${DEMO_TENANT_SLUG}`;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, auth: string | null, payload?: object) =>
  app.inject({ method, url, payload, headers: auth ? { authorization: `Bearer ${auth}` } : {} });
const data = <T>(res: { json(): unknown }) => (res.json() as { data: T }).data;
const staffToken = async (email: string) =>
  (
    (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { tenant: DEMO_TENANT_SLUG, email: `${email}@demo.pharmaplex.ng`, password: 'Demo@2026!' },
      })
    ).json() as { accessToken: string }
  ).accessToken;

/** Signs a shopper in with a one-time code (shown in tests, as outside production). */
async function shopper(phone: string, firstName = 'Mary', email?: string) {
  const req = data<{ challengeId: string; devCode: string }>(await call('POST', `${SHOP}/sign-in`, null, { phone }));
  const firstTry = await call('POST', `${SHOP}/verify`, null, { challengeId: req.challengeId, code: req.devCode });
  const res = data<{ needsName?: true }>(firstTry).needsName
    ? await call('POST', `${SHOP}/verify`, null, {
        challengeId: req.challengeId,
        code: req.devCode,
        firstName,
        lastName: 'Okoro',
        email,
      })
    : firstTry;
  if (res.statusCode !== 200) throw new Error(`verify ${phone}: ${res.body}`);
  return data<ShopSession>(res);
}

const onHand = async (locationId: string, productId: string) =>
  Number(
    (await prisma.stockLevel.aggregate({ where: { locationId, productId }, _sum: { quantity: true } }))._sum.quantity ??
      0,
  );

/** A product listed online with at least `packs` packs at both branches, OTC or prescription-only. */
async function productWithStock(rx: boolean): Promise<ShopProduct> {
  const all = data<ShopProduct[]>(await call('GET', `${SHOP}/products`, null));
  for (const p of all.filter((x) => x.inStock && x.drugClass === (rx ? 'POM' : 'OTC'))) {
    if ((await onHand(lekkiId, p.id)) >= p.packSize * 6 && (await onHand(ikejaId, p.id)) >= p.packSize * 6) return p;
  }
  throw new Error('No product with stock at both branches');
}

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = app.get(PrismaService);
  await resetDemo(prisma, 'Demo@2026!');
  const t = await prisma.tenant.findUniqueOrThrow({ where: { slug: DEMO_TENANT_SLUG } });
  tenantId = t.id;
  // Start with only the demo's pay-on-delivery account.
  await prisma.paymentIntent.deleteMany({ where: { tenantId } });
  await prisma.webhookReceipt.deleteMany({ where: { tenantId } });
  await prisma.paymentProviderAccount.deleteMany({ where: { tenantId } });
  await prisma.notifyProviderAccount.deleteMany({ where: { tenantId } });
  await seedShopDemo(prisma, tenantId);
  const locs = await prisma.location.findMany({ where: { tenantId } });
  lekkiId = locs.find((l) => l.name === 'Lekki Branch')!.id;
  ikejaId = locs.find((l) => l.name === 'Ikeja Branch')!.id;
  const http = app.get(ProviderHttp);
  http.send = async (url, init = {}) => {
    const json = gatewayAnswer(url, init.body);
    return { status: 200, ok: true, json, text: JSON.stringify(json) };
  };
  owner = await staffToken('owner');
}, 180_000);

afterAll(async () => {
  await app?.close();
});

describe('the shop', () => {
  it('shows the shop, its branches and ways to pay, without signing in', async () => {
    const info = data<ShopInfo>(await call('GET', SHOP, null));
    expect(info).toMatchObject({ name: 'Demo Pharmacy Ltd', currency: 'USD', rxMode: 'STRICT' });
    expect(info.branches.map((b) => b.name)).toEqual(['Ikeja Branch', 'Lekki Branch']);
    expect(info.payment).toHaveLength(1);
    manualId = info.payment[0]!.accountId;
    expect(info.payment[0]!.provider).toBe('MANUAL');
  });

  it('lists only what is sold online, with retail prices and stock', async () => {
    const p = await productWithStock(false);
    await call('PATCH', `/api/v1/commerce/catalogue/${p.id}`, owner, { visibleOnline: false });
    const names = data<ShopProduct[]>(
      await call('GET', `${SHOP}/products?q=${encodeURIComponent(p.genericName)}`, null),
    ).map((x) => x.id);
    expect(names).not.toContain(p.id);
    expect((await call('GET', `${SHOP}/products/${p.id}`, null)).statusCode).toBe(404);
    await call('PATCH', `/api/v1/commerce/catalogue/${p.id}`, owner, { visibleOnline: true });
    expect(data<ShopProduct>(await call('GET', `${SHOP}/products/${p.id}`, null)).inStock).toBe(true);
  });

  it('signs a new shopper in with a code, asking for a name once, and keeps shop tokens off staff routes', async () => {
    const s = await shopper('0803 777 0001', 'Ada');
    expect(s.customer).toMatchObject({ firstName: 'Ada', lastName: 'Okoro', phone: '+2348037770001' });
    expect(data<{ firstName: string }>(await call('GET', `${SHOP}/me`, s.token)).firstName).toBe('Ada');
    expect((await call('GET', '/api/v1/online-orders', s.token)).statusCode).toBe(401);
    expect((await call('GET', `${SHOP}/me`, owner)).statusCode).toBe(401);
    // Signing in again finds the same customer
    expect((await shopper('0803 777 0001')).customer.id).toBe(s.customer.id);
  });
});

describe('orders', () => {
  let s: ShopSession;
  let address: AddressDto;
  let otc: ShopProduct;

  beforeAll(async () => {
    s = await shopper('0803 777 0002', 'Ben');
    // Near Lekki
    address = data<AddressDto>(
      await call('POST', `${SHOP}/addresses`, s.token, {
        line1: '3 Admiralty Road',
        state: 'Lagos',
        geoLat: 6.44,
        geoLng: 3.48,
      }),
    );
    otc = await productWithStock(false);
  });

  it('fills a delivery from the nearest branch with everything, holds the stock, and refuses what one branch cannot fill', async () => {
    const q = data<ShopQuote>(
      await call('POST', `${SHOP}/quote`, s.token, {
        lines: [{ productId: otc.id, packs: 2 }],
        fulfilment: 'DELIVERY',
        addressId: address.id,
      }),
    );
    expect(q.location.name).toBe('Lekki Branch');
    expect(q.location.distanceKm).toBeLessThan(5);
    expect(BigInt(q.totalKobo)).toBe(BigInt(q.subtotalKobo) + BigInt(q.taxKobo));

    const huge = await call('POST', `${SHOP}/quote`, s.token, {
      lines: [{ productId: otc.id, packs: 500 }],
      fulfilment: 'DELIVERY',
      addressId: address.id,
    });
    expect(huge.statusCode).toBe(409);
    expect((huge.json() as { error: { code: string } }).error.code).toBe('NO_SINGLE_BRANCH');
  });

  it('takes a pay-on-delivery order through the branch to the door, taking the stock as it leaves', async () => {
    const before = await onHand(lekkiId, otc.id);
    const placed = await call('POST', `${SHOP}/orders`, s.token, {
      lines: [{ productId: otc.id, packs: 2 }],
      fulfilment: 'DELIVERY',
      addressId: address.id,
      paymentAccountId: manualId,
      returnUrl: 'https://shop.example.com/orders/{order}',
    });
    expect(placed.statusCode).toBe(201);
    const o = data<OrderDto>(placed);
    expect(o).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'UNPAID', fulfilment: 'DELIVERY' });
    expect(o.number).toMatch(/^W-\d{4}-\d{6}$/);
    expect(o.payment?.instructions).toContain('Pay when');
    const reservation = await prisma.stockReservation.findFirstOrThrow({ where: { sourceRef: o.number } });
    expect(reservation.state).toBe('FIRM');

    const step = (to: string) => call('POST', `/api/v1/online-orders/${o.id}/advance`, owner, { to });
    expect((await step('COMPLETED')).statusCode).toBe(409);
    expect(data<OrderDto>(await step('PICKING')).status).toBe('PICKING');
    expect(data<OrderDto>(await step('READY')).status).toBe('READY');
    expect(await onHand(lekkiId, otc.id)).toBe(before);
    expect(data<OrderDto>(await step('OUT_FOR_DELIVERY')).status).toBe('OUT_FOR_DELIVERY');
    expect(await onHand(lekkiId, otc.id)).toBe(before - 2 * otc.packSize);
    expect((await prisma.stockReservation.findUniqueOrThrow({ where: { id: reservation.id } })).state).toBe('CONSUMED');
    const done = data<OrderDto>(await step('COMPLETED'));
    // Paid at the door
    expect(done).toMatchObject({ status: 'COMPLETED', paymentStatus: 'PAID' });
    expect(done.history.map((h) => h.status)).toEqual([
      'PENDING_PAYMENT',
      'CONFIRMED',
      'PICKING',
      'READY',
      'OUT_FOR_DELIVERY',
      'COMPLETED',
    ]);

    // The shopper sees it, without staff notes, and nobody else's orders
    const mine = data<OrderDto[]>(await call('GET', `${SHOP}/orders`, s.token));
    expect(mine.map((x) => x.id)).toContain(o.id);
    const other = await shopper('0803 777 0003', 'Cy');
    expect((await call('GET', `${SHOP}/orders/${o.id}`, other.token)).statusCode).toBe(404);
  });

  it('holds a prescription-only order for the pharmacist, who approves or rejects it', async () => {
    const pom = await productWithStock(true);
    const order = (prescriptions: Record<string, string> = {}) =>
      call('POST', `${SHOP}/orders`, s.token, {
        lines: [{ productId: pom.id, packs: 1 }],
        fulfilment: 'PICKUP',
        locationId: lekkiId,
        prescriptions,
        paymentAccountId: manualId,
        returnUrl: 'https://shop.example.com/orders/{order}',
      });
    const blocked = await order();
    expect(blocked.statusCode).toBe(422);
    expect((blocked.json() as { error: { code: string } }).error.code).toBe('RX_REQUIRED');

    const notAnImage = await app.inject({
      method: 'POST',
      url: `${SHOP}/prescriptions`,
      payload: Buffer.from('hello'),
      headers: { authorization: `Bearer ${s.token}`, 'content-type': 'image/png' },
    });
    expect(notAnImage.statusCode).toBe(400);
    const upload = data<{ id: string }>(
      await app.inject({
        method: 'POST',
        url: `${SHOP}/prescriptions`,
        payload: PNG,
        headers: { authorization: `Bearer ${s.token}`, 'content-type': 'image/png' },
      }),
    );
    const o = data<OrderDto>(await order({ [pom.id]: upload.id }));
    expect(o).toMatchObject({ status: 'PENDING_RX', rxState: 'PENDING' });

    // The Lekki pharmacist sees it; the Ikeja one does not.
    const lekki = await staffToken('pharmacist.lekki');
    const ikeja = await staffToken('pharmacist');
    expect(
      data<RxQueueItem[]>(await call('GET', '/api/v1/online-orders/rx-queue', ikeja)).map((r) => r.orderId),
    ).not.toContain(o.id);
    const item = data<RxQueueItem[]>(await call('GET', '/api/v1/online-orders/rx-queue', lekki)).find(
      (r) => r.orderId === o.id,
    )!;
    expect(item).toMatchObject({ timing: 'BEFORE_DISPATCH', uploadId: upload.id });
    const file = await call('GET', `/api/v1/online-orders/prescriptions/${upload.id}`, lekki);
    expect(file.headers['content-type']).toBe('image/png');
    expect(
      (await call('GET', `/api/v1/online-orders/prescriptions/${upload.id}`, await staffToken('cashier'))).statusCode,
    ).toBe(403);

    expect(
      (await call('POST', `/api/v1/online-orders/reviews/${item.reviewId}`, lekki, { approve: false })).statusCode,
    ).toBe(400);
    const approved = data<OrderDto>(
      await call('POST', `/api/v1/online-orders/reviews/${item.reviewId}`, lekki, { approve: true }),
    );
    expect(approved).toMatchObject({ status: 'CONFIRMED', rxState: 'APPROVED' });

    // A second one is rejected: the order stops and its stock is released.
    const second = data<OrderDto>(await order({ [pom.id]: upload.id }));
    const item2 = data<RxQueueItem[]>(await call('GET', '/api/v1/online-orders/rx-queue', lekki)).find(
      (r) => r.orderId === second.id,
    )!;
    const rejected = data<OrderDto>(
      await call('POST', `/api/v1/online-orders/reviews/${item2.reviewId}`, lekki, {
        approve: false,
        note: 'Prescription expired',
      }),
    );
    expect(rejected).toMatchObject({ status: 'REJECTED', rxState: 'REJECTED' });
    expect((await prisma.stockReservation.findFirstOrThrow({ where: { sourceRef: second.number } })).state).toBe(
      'RELEASED',
    );
  });

  it('takes card payments through the gateway and confirms the order when the gateway says so', async () => {
    const secret = 'sk_test_shop';
    const account = data<{ id: string }>(
      await call('POST', '/api/v1/integrations', owner, {
        channel: 'PAYMENT',
        provider: 'PAYSTACK',
        displayName: 'Cards',
        priority: 1,
        secrets: { secretKey: secret },
      }),
    );
    const buyer = await shopper('0803 777 0004', 'Dee', 'dee@example.com');
    gatewayAnswer = (url, body) =>
      url.includes('initialize')
        ? { data: { authorization_url: 'https://checkout.paystack.com/x', reference: JSON.parse(body!).reference } }
        : { data: { status: 'success', amount: Number(BigInt(placed.totalKobo)), currency: 'USD' } };
    const res = await call('POST', `${SHOP}/orders`, buyer.token, {
      lines: [{ productId: otc.id, packs: 1 }],
      fulfilment: 'PICKUP',
      locationId: ikejaId,
      paymentAccountId: account.id,
      returnUrl: 'https://shop.example.com/orders/{order}',
    });
    const placed = data<OrderDto>(res);
    expect(placed).toMatchObject({
      status: 'PENDING_PAYMENT',
      payment: { checkoutUrl: 'https://checkout.paystack.com/x' },
    });

    const intent = await prisma.paymentIntent.findFirstOrThrow({ where: { sourceRef: placed.number } });
    const raw = JSON.stringify({ event: 'charge.success', data: { id: 77, reference: intent.id } });
    const hook = await app.inject({
      method: 'POST',
      url: `/api/v1/payments/webhooks/${DEMO_TENANT_SLUG}/${account.id}`,
      payload: raw,
      headers: {
        'content-type': 'application/json',
        'x-paystack-signature': createHmac('sha512', secret).update(raw).digest('hex'),
      },
    });
    expect(hook.json()).toEqual({ received: true, outcome: 'SUCCEEDED' });
    expect(data<OrderDto>(await call('GET', `${SHOP}/orders/${placed.id}`, buyer.token))).toMatchObject({
      status: 'CONFIRMED',
      paymentStatus: 'PAID',
    });
    expect((await prisma.stockReservation.findFirstOrThrow({ where: { sourceRef: placed.number } })).state).toBe(
      'FIRM',
    );

    // An order left unpaid past its hold is cancelled and its stock goes back.
    const unpaid = data<OrderDto>(
      await call('POST', `${SHOP}/orders`, buyer.token, {
        lines: [{ productId: otc.id, packs: 1 }],
        fulfilment: 'PICKUP',
        locationId: ikejaId,
        paymentAccountId: account.id,
        returnUrl: 'https://shop.example.com/orders/{order}',
      }),
    );
    await prisma.$executeRaw`UPDATE inventory.stock_reservations SET expires_at = now() - interval '1 minute' WHERE source_ref = ${unpaid.number}`;
    const list = data<OrderDto[]>(await call('GET', '/api/v1/online-orders', owner));
    expect(list.find((x) => x.id === unpaid.id)).toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'Not paid in time',
    });
  });

  it('lets the shopper cancel before the branch starts, and refuses a branch that lacks the stock', async () => {
    const o = data<OrderDto>(
      await call('POST', `${SHOP}/orders`, s.token, {
        lines: [{ productId: otc.id, packs: 1 }],
        fulfilment: 'PICKUP',
        locationId: ikejaId,
        paymentAccountId: manualId,
        returnUrl: 'https://shop.example.com/orders/{order}',
      }),
    );
    expect(data<OrderDto>(await call('POST', `${SHOP}/orders/${o.id}/cancel`, s.token)).status).toBe('CANCELLED');
    const tooMany = await call('POST', `${SHOP}/quote`, s.token, {
      lines: [{ productId: otc.id, packs: 400 }],
      fulfilment: 'PICKUP',
      locationId: ikejaId,
    });
    expect(tooMany.statusCode).toBe(409);
  });
});
