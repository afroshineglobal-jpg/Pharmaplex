import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { CatalogueRow, ProductImageDto, ShopProduct } from '@pharmaplex/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../bootstrap';
import { loadConfig } from '../../../config';
import { PrismaService } from '../../../prisma/prisma.service';
import { DEMO_TENANT_SLUG, seedDemo } from '../../../seed/seed-demo';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let owner: string;
let cashier: string;
let productId: string;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 7)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 9)]);
const token = async (email: string) =>
  (
    (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { tenant: DEMO_TENANT_SLUG, email: `${email}@demo.pharmaplex.ng`, password: 'Demo@2026!' },
      })
    ).json() as { accessToken: string }
  ).accessToken;
const upload = (auth: string, body: Buffer, type: string) =>
  app.inject({
    method: 'POST',
    url: `/api/v1/products/${productId}/images`,
    payload: body,
    headers: { authorization: `Bearer ${auth}`, 'content-type': type },
  });
const data = <T>(res: { json(): unknown }) => (res.json() as { data: T }).data;

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const prisma = app.get(PrismaService);
  await seedDemo(prisma, 'Demo@2026!');
  [owner, cashier] = await Promise.all([token('owner'), token('cashier')]);
  const rows = data<CatalogueRow[]>(
    await app.inject({
      method: 'GET',
      url: '/api/v1/commerce/catalogue?q=paracetamol',
      headers: { authorization: `Bearer ${owner}` },
    }),
  );
  productId = rows.find((r) => r.listedRetail)!.id;
  await prisma.productImage.deleteMany({ where: { productId } });
}, 120_000);

afterAll(async () => {
  await app?.close();
});

describe('product photos', () => {
  it('takes real photos only, from staff who manage stock', async () => {
    expect((await upload(owner, Buffer.from('not a photo'), 'image/png')).statusCode).toBe(400);
    expect((await upload(owner, PNG, 'image/gif')).statusCode).toBe(415);
    expect((await upload(cashier, PNG, 'image/png')).statusCode).toBe(403);
    const first = data<ProductImageDto[]>(await upload(owner, PNG, 'image/png'));
    const both = data<ProductImageDto[]>(await upload(owner, JPEG, 'image/jpeg'));
    expect(both.map((i) => i.position)).toEqual([0, 1]);
    expect(both[0]!.id).toBe(first[0]!.id);
  });

  it('serves photos to the shop with long caching, main photo first, and reorders and removes them', async () => {
    const list = data<ProductImageDto[]>(
      await app.inject({
        method: 'GET',
        url: `/api/v1/products/${productId}/images`,
        headers: { authorization: `Bearer ${cashier}` },
      }),
    );
    const res = await app.inject({ method: 'GET', url: `/api/v1/shop/${DEMO_TENANT_SLUG}/images/${list[1]!.id}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['cache-control']).toContain('immutable');
    expect(res.rawPayload.equals(JPEG)).toBe(true);

    const main = data<ProductImageDto[]>(
      await app.inject({
        method: 'POST',
        url: `/api/v1/products/${productId}/images/${list[1]!.id}/main`,
        headers: { authorization: `Bearer ${owner}` },
      }),
    );
    expect(main.map((i) => i.id)).toEqual([list[1]!.id, list[0]!.id]);
    const shop = data<ShopProduct>(
      await app.inject({ method: 'GET', url: `/api/v1/shop/${DEMO_TENANT_SLUG}/products/${productId}` }),
    );
    expect(shop.imageIds).toEqual([list[1]!.id, list[0]!.id]);

    const left = data<ProductImageDto[]>(
      await app.inject({
        method: 'DELETE',
        url: `/api/v1/products/${productId}/images/${list[1]!.id}`,
        headers: { authorization: `Bearer ${owner}` },
      }),
    );
    expect(left).toMatchObject([{ id: list[0]!.id, position: 0 }]);
    expect(
      (await app.inject({ method: 'GET', url: `/api/v1/shop/${DEMO_TENANT_SLUG}/images/${list[1]!.id}` })).statusCode,
    ).toBe(404);
  });
});
