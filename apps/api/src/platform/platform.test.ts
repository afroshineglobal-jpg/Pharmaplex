import 'reflect-metadata';
import { NotFoundException } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { apiErrorSchema, readinessSchema, requestContextInfoSchema, serviceInfoSchema } from '@pharmaplex/contracts';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../bootstrap';
import { loadConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { DEMO_TENANT_SLUG, seedDemo } from '../seed/seed-demo';
import { RequestContext } from './context/request-context';
import { AppError } from './http/app-error';
import { toApiError } from './http/to-api-error';
import { ZodValidationPipe } from './http/zod-validation.pipe';
import { UUID_RE, uuidv7 } from './ids';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await seedDemo(app.get(PrismaService), 'Demo@2026!');
});

afterAll(async () => {
  await app?.close();
});

const get = (url: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers });

async function ownerToken() {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { tenant: DEMO_TENANT_SLUG, email: 'owner@demo.pharmaplex.ng', password: 'Demo@2026!' },
  });
  return (res.json() as { accessToken: string }).accessToken;
}

describe('container probes', () => {
  it('GET /health/live answers without the /api prefix', async () => {
    const res = await get('/health/live');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'live' });
  });

  it('GET /health/ready checks the database and reports Redis as not configured', async () => {
    const res = await get('/health/ready');
    expect(res.statusCode).toBe(200);
    expect(readinessSchema.parse(res.json())).toEqual({
      status: 'ready',
      checks: { database: 'up', redis: 'not_configured' },
    });
  });

  it('keeps the existing GET /api/health unchanged', async () => {
    const res = await get('/api/health');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', database: 'up' });
  });
});

describe('request ids', () => {
  it('gives every response an X-Request-Id (a new UUIDv7)', async () => {
    const res = await get('/health/live');
    expect(String(res.headers['x-request-id'])).toMatch(UUID_RE);
  });

  it('keeps a safe incoming X-Request-Id and replaces an unsafe one', async () => {
    expect((await get('/health/live', { 'x-request-id': 'edge-abc-12345' })).headers['x-request-id']).toBe(
      'edge-abc-12345',
    );
    expect((await get('/health/live', { 'x-request-id': 'bad id<script>' })).headers['x-request-id']).toMatch(UUID_RE);
  });
});

describe('v1 envelope and errors', () => {
  it('wraps a v1 response as { data, meta.requestId }', async () => {
    const res = await get('/api/v1/meta');
    expect(res.statusCode).toBe(200);
    const body = z.object({ data: serviceInfoSchema, meta: z.object({ requestId: z.string() }) }).parse(res.json());
    expect(body.data.service).toBe('pharmaplex-api');
    expect(body.meta.requestId).toBe(res.headers['x-request-id']);
  });

  it('answers an unknown v1 route with a NOT_FOUND error envelope', async () => {
    const res = await get('/api/v1/no-such-thing');
    expect(res.statusCode).toBe(404);
    const body = apiErrorSchema.parse(res.json());
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('answers a v1 route without a token with UNAUTHORIZED', async () => {
    const res = await get('/api/v1/meta/context');
    expect(res.statusCode).toBe(401);
    expect(apiErrorSchema.parse(res.json()).error.code).toBe('UNAUTHORIZED');
  });

  it('keeps the existing /api error shape for the current web app', async () => {
    const res = await get('/api/dashboard/summary');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ statusCode: 401 });
  });
});

describe('request context', () => {
  it('carries the signed-in tenant, user and role into the handler', async () => {
    const token = await ownerToken();
    const res = await get('/api/v1/meta/context', { authorization: `Bearer ${token}` });
    expect(res.statusCode).toBe(200);
    const ctx = requestContextInfoSchema.parse((res.json() as { data: unknown }).data);
    expect(ctx.role).toBe('OWNER');
    expect(ctx.requestId).toBe(res.headers['x-request-id']);
  });

  it('is empty outside a request and throws when required', () => {
    expect(RequestContext.current()).toBeUndefined();
    expect(() => RequestContext.require()).toThrow(/No request context/);
  });

  it('survives awaits inside run()', async () => {
    const data = { requestId: 'r-1', tenantId: null, userId: null, role: null, locationId: null };
    const seen = await RequestContext.run(data, async () => {
      await new Promise((r) => setTimeout(r, 5));
      return RequestContext.current()?.requestId;
    });
    expect(seen).toBe('r-1');
  });
});

describe('error mapping', () => {
  it('keeps an AppError code, status and details', () => {
    const mapped = toApiError(AppError.conflict('VERSION_CONFLICT', 'Changed', { version: 3 }), 'req-1');
    expect(mapped).toEqual({
      status: 409,
      body: { error: { code: 'VERSION_CONFLICT', message: 'Changed', details: { version: 3 }, requestId: 'req-1' } },
      unexpected: false,
    });
  });

  it('maps Nest HTTP exceptions by status', () => {
    expect(toApiError(new NotFoundException('Gone'), 'r').body.error).toMatchObject({
      code: 'NOT_FOUND',
      message: 'Gone',
    });
  });

  it('maps known Prisma errors and hides unknown ones', () => {
    expect(toApiError({ code: 'P2002' }, 'r').status).toBe(409);
    const unknown = toApiError(new Error('secret table detail'), 'r');
    expect(unknown.status).toBe(500);
    expect(unknown.unexpected).toBe(true);
    expect(unknown.body.error.message).not.toContain('secret');
  });

  it('turns schema failures into VALIDATION_FAILED with field issues', () => {
    const pipe = new ZodValidationPipe(z.object({ name: z.string().min(2) }));
    try {
      pipe.transform({ name: 'x' });
      expect.unreachable();
    } catch (e) {
      const mapped = toApiError(e, 'r');
      expect(mapped.status).toBe(422);
      expect(mapped.body.error.code).toBe('VALIDATION_FAILED');
      expect(mapped.body.error.details).toMatchObject({ issues: [{ path: ['name'] }] });
    }
  });
});

describe('ids and config', () => {
  it('makes UUIDv7s that sort by time', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(a).toMatch(UUID_RE);
    expect(a[14]).toBe('7');
    expect(a < b).toBe(true);
  });

  it('rejects a bad environment with the variable named', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://x/y' })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ NODE_ENV: 'test' })).toThrow(/DATABASE_URL is required/);
    expect(() => loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgresql://x/y', PORT: 'abc' })).toThrow();
  });
});
