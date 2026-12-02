import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './bootstrap';
import { loadConfig } from './config';
import { PrismaService } from './prisma/prisma.service';
import { DEMO_TENANT_SLUG, demoBarcode, seedDemo } from './seed/seed-demo';
import { DEMO_PRODUCTS } from './seed/products';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let prisma: PrismaService;

async function makeTenant(label: string) {
  const tenant = await prisma.tenant.create({ data: { slug: `t-${label}-${randomUUID().slice(0, 8)}`, name: `Test ${label}` } });
  await prisma.withTenant(tenant.id, (tx) =>
    tx.product.create({
      data: {
        tenantId: tenant.id, sku: 'SKU-1', name: `${label} product`, genericName: 'Paracetamol', dosageForm: 'Tablet',
        category: 'Pain', unitName: 'tablet', packSize: 10, packPriceKobo: 1000n, packCostKobo: 700n,
      },
    }),
  );
  return tenant;
}

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = app.get(PrismaService);
  await seedDemo(prisma, 'Demo@2026!');
});

afterAll(async () => {
  await app?.close();
});

describe('row-level security', () => {
  it('shows each tenant only its own rows', async () => {
    const a = await makeTenant('a');
    const b = await makeTenant('b');
    const seenByA = await prisma.withTenant(a.id, (tx) => tx.product.findMany());
    expect(seenByA.map((p) => p.name)).toEqual(['a product']);
    const seenByB = await prisma.withTenant(b.id, (tx) => tx.product.findMany({ where: { tenantId: a.id } }));
    expect(seenByB).toEqual([]);
  });

  it('refuses to write a row for another tenant', async () => {
    const a = await makeTenant('c');
    const b = await makeTenant('d');
    await expect(
      prisma.withTenant(a.id, (tx) =>
        tx.location.create({ data: { tenantId: b.id, name: 'Sneaky', kind: 'BRANCH', city: 'Abuja' } }),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('shows nothing when no tenant is set', async () => {
    const rows = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE pharmaplex_app');
      return tx.product.findMany();
    });
    expect(rows).toEqual([]);
  });
});

describe('sign-in and dashboard', () => {
  const login = (body: object) => app.inject({ method: 'POST', url: '/api/auth/login', payload: body });

  it('signs in the demo owner and returns the dashboard summary', async () => {
    const res = await login({ tenant: DEMO_TENANT_SLUG, email: 'owner@demo.pharmaplex.ng', password: 'Demo@2026!' });
    expect(res.statusCode).toBe(200);
    const { accessToken, user } = res.json();
    expect(user.role).toBe('OWNER');

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${accessToken}` } });
    expect(me.json().fullName).toBe('Elizabeth Carter');

    const summary = await app.inject({
      method: 'GET', url: '/api/dashboard/summary', headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(summary.statusCode).toBe(200);
    expect(summary.json()).toMatchObject({ tenantName: 'Demo Pharmacy Ltd', productCount: DEMO_PRODUCTS.length, userCount: 10 });
    // Other test files may add outlets to the shared demo; the three demo locations are always there.
    expect((summary.json().locations as { name: string }[]).map((l) => l.name)).toEqual(
      expect.arrayContaining(['Central Warehouse', 'Ikeja Branch', 'Lekki Branch']),
    );
  });

  it('rejects a wrong password, an unknown tenant and a bad body', async () => {
    expect((await login({ tenant: DEMO_TENANT_SLUG, email: 'owner@demo.pharmaplex.ng', password: 'wrong-pass' })).statusCode).toBe(401);
    expect((await login({ tenant: 'no-such-chain', email: 'owner@demo.pharmaplex.ng', password: 'Demo@2026!' })).statusCode).toBe(401);
    expect((await login({ tenant: 'Bad Slug', email: 'x', password: '1' })).statusCode).toBe(400);
  });

  it('requires a token on protected routes and keeps health public', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/dashboard/summary' })).statusCode).toBe(401);
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.json()).toMatchObject({ status: 'ok', database: 'up' });
  });

  it('a user of one tenant cannot read another tenant even with a valid token', async () => {
    const other = await makeTenant('e');
    await prisma.withTenant(other.id, async (tx) =>
      tx.user.create({
        data: { tenantId: other.id, email: 'boss@other.ng', fullName: 'Other Boss', role: 'OWNER', passwordHash: await argon2.hash('Other@2026!') },
      }),
    );
    const res = await login({ tenant: other.slug, email: 'boss@other.ng', password: 'Other@2026!' });
    const summary = await app.inject({
      method: 'GET', url: '/api/dashboard/summary', headers: { authorization: `Bearer ${res.json().accessToken}` },
    });
    expect(summary.json()).toMatchObject({ tenantName: other.name, productCount: 1, userCount: 1 });
  });
});

describe('demo seed', () => {
  it('makes valid EAN-13 barcodes', () => {
    expect(demoBarcode(1)).toMatch(/^615\d{10}$/);
  });
});
