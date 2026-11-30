import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiClient, ApiError, NetworkError } from './client';

const respond = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  vi.fn(
    async () =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } }),
  );

describe('ApiClient', () => {
  it('sends the token and key, and unwraps the envelope', async () => {
    const fetch = respond(201, { data: { id: 'x' }, meta: { requestId: 'r-1' } }, { 'idempotency-replayed': 'true' });
    const client = new ApiClient({ getToken: () => 'tok', fetch });
    const res = await client.post(
      '/things',
      { a: 1 },
      { schema: z.object({ id: z.string() }), idempotencyKey: 'key-12345' },
    );

    expect(res).toEqual({ data: { id: 'x' }, requestId: 'r-1', nextCursor: null, replayed: true });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/things');
    expect(init.headers).toMatchObject({ authorization: 'Bearer tok', 'idempotency-key': 'key-12345' });
  });

  it('turns an error envelope into ApiError with code, request id and field issues', async () => {
    const fetch = respond(422, {
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Bad',
        details: { issues: [{ path: ['note'], message: 'Too long', code: 'too_big' }] },
        requestId: 'r-2',
      },
    });
    const client = new ApiClient({ getToken: () => null, fetch });
    const err = await client.get('/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, code: 'VALIDATION_FAILED', requestId: 'r-2' });
    expect((err as ApiError).issues[0]?.path).toEqual(['note']);
  });

  it('calls onUnauthorized on 401 and reports a failed connection as NetworkError', async () => {
    const onUnauthorized = vi.fn();
    const client = new ApiClient({
      getToken: () => null,
      onUnauthorized,
      fetch: respond(401, { error: { code: 'UNAUTHORIZED', message: 'Sign in', requestId: 'r' } }),
    });
    await expect(client.get('/x')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(onUnauthorized).toHaveBeenCalledOnce();

    const offline = new ApiClient({
      getToken: () => null,
      fetch: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    });
    await expect(offline.get('/x')).rejects.toBeInstanceOf(NetworkError);
  });

  it('rejects data that does not match the schema', async () => {
    const client = new ApiClient({
      getToken: () => null,
      fetch: respond(200, { data: { id: 1 }, meta: { requestId: 'r' } }),
    });
    await expect(client.get('/x', { schema: z.object({ id: z.string() }) })).rejects.toThrow();
  });
});
