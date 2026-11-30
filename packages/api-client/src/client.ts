import { apiErrorSchema, type FieldIssue } from '@pharmaplex/contracts';
import type { ZodType } from 'zod';

/**
 * A v1 API error with its stable code, for example VALIDATION_FAILED or
 * IDEMPOTENCY_KEY_REUSED. `requestId` is what a user quotes to support.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId: string | null,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Field problems of a VALIDATION_FAILED error, if any. */
  get issues(): FieldIssue[] {
    const d = this.details as { issues?: FieldIssue[] } | undefined;
    return d?.issues ?? [];
  }
}

/** The server could not be reached at all. */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super('No connection to the server', { cause });
    this.name = 'NetworkError';
  }
}

export interface ApiClientOptions {
  /** Base URL of the API; '' when the app is served from the same host (it then calls /api/v1/...). */
  baseUrl?: string;
  /** Returns the current access token, or null when signed out. */
  getToken: () => string | null;
  /** Called on 401, for example to send the user to sign-in. */
  onUnauthorized?: () => void;
  fetch?: typeof fetch;
}

export interface RequestOptions<T> {
  /** Validates `data` from the envelope; recommended for every call. */
  schema?: ZodType<T>;
  /** Sent as Idempotency-Key; required by the API for anything that creates or moves money or stock. */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export interface ApiResponse<T> {
  data: T;
  requestId: string;
  nextCursor: string | null;
  /** True when the server returned an earlier result for the same Idempotency-Key. */
  replayed: boolean;
}

/** A small typed client for `/api/v1`: unwraps `{ data, meta }`, turns `{ error }` into ApiError. */
export class ApiClient {
  private readonly base: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: ApiClientOptions) {
    this.base = `${(opts.baseUrl ?? '').replace(/\/$/, '')}/api/v1`;
    this.fetchImpl = opts.fetch ?? ((...args) => globalThis.fetch(...args));
  }

  get<T>(path: string, opts: RequestOptions<T> = {}) {
    return this.request<T>('GET', path, undefined, opts);
  }
  post<T>(path: string, body: unknown, opts: RequestOptions<T> = {}) {
    return this.request<T>('POST', path, body, opts);
  }
  patch<T>(path: string, body: unknown, opts: RequestOptions<T> = {}) {
    return this.request<T>('PATCH', path, body, opts);
  }
  delete<T>(path: string, opts: RequestOptions<T> = {}) {
    return this.request<T>('DELETE', path, undefined, opts);
  }

  async request<T>(method: string, path: string, body: unknown, opts: RequestOptions<T>): Promise<ApiResponse<T>> {
    const token = this.opts.getToken();
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;

    let res: Response;
    try {
      res = await this.fetchImpl(`${this.base}${path.startsWith('/') ? path : `/${path}`}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: opts.signal,
      });
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') throw err;
      throw new NetworkError(err);
    }

    const requestId = res.headers.get('x-request-id');
    const json: unknown = res.status === 204 ? null : await res.json().catch(() => null);

    if (!res.ok) {
      if (res.status === 401) this.opts.onUnauthorized?.();
      const parsed = apiErrorSchema.safeParse(json);
      if (parsed.success) {
        const e = parsed.data.error;
        throw new ApiError(res.status, e.code, e.message, e.requestId, e.details);
      }
      throw new ApiError(
        res.status,
        res.status >= 500 ? 'INTERNAL' : 'BAD_REQUEST',
        `Request failed (${res.status})`,
        requestId,
      );
    }

    const envelope = (json ?? { data: null, meta: {} }) as {
      data: unknown;
      meta?: { requestId?: string; nextCursor?: string | null };
    };
    const data = opts.schema ? opts.schema.parse(envelope.data) : (envelope.data as T);
    return {
      data,
      requestId: envelope.meta?.requestId ?? requestId ?? '',
      nextCursor: envelope.meta?.nextCursor ?? null,
      replayed: res.headers.get('idempotency-replayed') === 'true',
    };
  }
}

/** A fresh idempotency key for one user action (keep it if the action is retried). */
export const newIdempotencyKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;
