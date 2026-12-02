import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ALL_PERMISSIONS, roleDtoSchema, userDtoSchema } from '@pharmaplex/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../bootstrap';
import { loadConfig } from '../../../config';
import { PrismaService } from '../../../prisma/prisma.service';
import { DEMO_TENANT_SLUG, seedDemo } from '../../../seed/seed-demo';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let owner: string;
let cashier: string;
let ikejaId: string;

async function token(email: string, password = 'Demo@2026!') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { tenant: DEMO_TENANT_SLUG, email, password },
  });
  return (res.json() as { accessToken: string }).accessToken;
}

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, auth: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { authorization: `Bearer ${auth}` } });

const me = async (auth: string) =>
  (await call('GET', '/api/auth/me', auth)).json() as {
    permissions: string[];
    roleName: string;
    tenant: { currency: string };
  };

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const prisma = app.get(PrismaService);
  await seedDemo(prisma, 'Demo@2026!');
  owner = await token('owner@demo.pharmaplex.ng');
  cashier = await token('cashier@demo.pharmaplex.ng');
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { slug: DEMO_TENANT_SLUG } });
  ikejaId = (
    await prisma.withTenant(tenant.id, (tx) =>
      tx.location.findFirstOrThrow({ where: { name: { startsWith: 'Ikeja' } } }),
    )
  ).id;
});

afterAll(async () => {
  await app?.close();
});

describe('functions in the session', () => {
  it('gives the owner every function and a cashier only theirs', async () => {
    expect((await me(owner)).permissions.sort()).toEqual([...ALL_PERMISSIONS].sort());
    const c = await me(cashier);
    expect(c.permissions).toContain('till.sell');
    expect(c.permissions).not.toContain('users.manage');
    expect(c.roleName).toBe('Cashier');
  });

  it('keeps users and roles to people with users.manage', async () => {
    expect((await call('GET', '/api/v1/users', cashier)).statusCode).toBe(403);
    expect((await call('GET', '/api/v1/roles', cashier)).statusCode).toBe(403);
    const users = await call('GET', '/api/v1/users', owner);
    expect(users.statusCode).toBe(200);
    expect(userDtoSchema.array().parse(users.json().data).length).toBeGreaterThan(5);
    const roles = roleDtoSchema.array().parse((await call('GET', '/api/v1/roles', owner)).json().data);
    expect(roles.filter((r) => r.builtIn).map((r) => r.name)).toEqual([
      'Owner',
      'Pharmacist',
      'Storekeeper',
      'Cashier',
      'Investor',
      'Accountant',
      'Commercial manager',
      'Courier',
    ]);
  });
});

describe('custom roles', () => {
  it('a role the owner defines decides what its users can do, and changes apply at once', async () => {
    const name = `Senior cashier ${randomUUID().slice(0, 6)}`;
    const created = await call('POST', '/api/v1/roles', owner, {
      name,
      baseRole: 'CASHIER',
      permissions: ['till.sell', 'sales.view', 'customers.serve', 'discounts.view', 'stock.view'],
    });
    expect(created.statusCode).toBe(201);
    const role = roleDtoSchema.parse(created.json().data);

    const email = `senior-${randomUUID().slice(0, 8)}@demo.pharmaplex.ng`;
    const user = await call('POST', '/api/v1/users', owner, {
      email,
      fullName: 'Rachel Morgan',
      password: 'Senior@2026!',
      role: role.id,
      locationId: ikejaId,
    });
    expect(user.statusCode).toBe(201);
    expect(user.json().data).toMatchObject({
      roleName: name,
      role: 'CASHIER',
      locationName: expect.stringMatching(/^Ikeja/),
    });

    const senior = await token(email, 'Senior@2026!');
    expect((await me(senior)).permissions.sort()).toEqual([
      'customers.serve',
      'discounts.view',
      'sales.view',
      'stock.view',
      'till.sell',
    ]);
    // The discount codes page needs discounts.view: the custom role has it, a plain cashier does not.
    expect((await call('GET', '/api/discount-codes', senior)).statusCode).toBe(200);
    expect((await call('GET', '/api/discount-codes', cashier)).statusCode).toBe(403);

    await call('PATCH', `/api/v1/roles/${role.id}`, owner, {
      name,
      baseRole: 'CASHIER',
      permissions: ['till.sell', 'sales.view'],
    });
    expect((await call('GET', '/api/discount-codes', senior)).statusCode).toBe(403);

    // A role in use cannot be deleted; switching a user off ends their access.
    expect((await call('DELETE', `/api/v1/roles/${role.id}`, owner)).json().error.code).toBe('ROLE_IN_USE');
    await call('PATCH', `/api/v1/users/${user.json().data.id}`, owner, { active: false });
    expect((await call('GET', '/api/sales', senior)).statusCode).toBe(401);
  });

  it('refuses a built-in name, a missing branch and locking yourself out', async () => {
    expect(
      (await call('POST', '/api/v1/roles', owner, { name: 'cashier', baseRole: 'CASHIER', permissions: [] })).json()
        .error.code,
    ).toBe('ROLE_NAME_TAKEN');
    const noBranch = await call('POST', '/api/v1/users', owner, {
      email: `x-${randomUUID().slice(0, 8)}@demo.pharmaplex.ng`,
      fullName: 'No Branch',
      password: 'Branch@2026!',
      role: 'builtin:CASHIER',
      locationId: null,
    });
    expect(noBranch.statusCode).toBe(400);
    const self = (await call('GET', '/api/auth/me', owner)).json() as { id: string };
    expect((await call('PATCH', `/api/v1/users/${self.id}`, owner, { active: false })).json().error.code).toBe(
      'CANNOT_LOCK_YOURSELF_OUT',
    );
  });
});

describe('settings', () => {
  it('changes the company currency for everyone', async () => {
    const before = (await call('GET', '/api/v1/settings', owner)).json().data;
    expect(before.currency).toBe('USD');
    expect((await call('PATCH', '/api/v1/settings', owner, { ...before, currency: 'EUR' })).statusCode).toBe(200);
    expect((await me(cashier)).tenant.currency).toBe('EUR');
    expect((await call('PATCH', '/api/v1/settings', cashier, before)).statusCode).toBe(403);
    await call('PATCH', '/api/v1/settings', owner, before);
  });
});
