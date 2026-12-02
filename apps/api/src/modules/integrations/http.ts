import { Injectable } from '@nestjs/common';

export interface HttpResponse {
  status: number;
  ok: boolean;
  text: string;
  json: unknown;
}

/** Outbound calls to providers: one place for the timeout, so tests can replace it. */
@Injectable()
export class ProviderHttp {
  async send(
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {},
  ): Promise<HttpResponse> {
    let res: Response;
    try {
      res = await fetch(url, {
        method: init.method ?? 'GET',
        headers: init.headers,
        body: init.body,
        signal: AbortSignal.timeout(init.timeoutMs ?? 15_000),
      });
    } catch (e) {
      const timeout = e instanceof Error && e.name === 'TimeoutError';
      throw new Error(
        timeout ? `No answer from ${new URL(url).host} in time` : `Could not reach ${new URL(url).host}`,
        {
          cause: e,
        },
      );
    }
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, ok: res.ok, text, json };
  }
}

/** Reads "data.authorization_url" or "items.0.id" out of a JSON value. */
export function pick(value: unknown, path: string): unknown {
  return path
    .split('.')
    .filter(Boolean)
    .reduce<unknown>((v, key) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[key] : undefined), value);
}

/**
 * Fills {{name}} placeholders. In JSON bodies values are escaped for a JSON
 * string, so a message with quotes cannot break the request.
 */
export function render(template: string, values: Record<string, string>, as: 'json' | 'form' | 'text' = 'text') {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_m, key: string) => {
    const v = values[key] ?? '';
    if (as === 'json') return JSON.stringify(v).slice(1, -1);
    if (as === 'form') return encodeURIComponent(v);
    return v;
  });
}

/** "Name: value" lines → headers, with placeholders filled. */
export function headerLines(text: string | undefined, values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of (text ?? '').split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) out[line.slice(0, i).trim()] = render(line.slice(i + 1).trim(), values);
  }
  return out;
}

export const form = (values: Record<string, string>) => new URLSearchParams(values).toString();

/** A short reason from a provider's error body, for the owner and the logs. */
export function reasonOf(res: HttpResponse): string {
  const j = res.json as Record<string, unknown> | null;
  const msg = j && (j.message ?? j.error ?? j.detail ?? (j.errors as unknown));
  const text = typeof msg === 'string' ? msg : res.text.slice(0, 200);
  return `HTTP ${res.status}${text ? `: ${text}` : ''}`;
}
