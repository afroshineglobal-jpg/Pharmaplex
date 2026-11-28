import type { DashboardSummary, LoginRequest, LoginResponse, SessionUser } from '@pharmaplex/contracts';

const TOKEN_KEY = 'pharmaplex.token';

export function getToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable: stay signed in for this page only */
  }
}

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, typeof body.message === 'string' ? body.message : `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  login: (body: LoginRequest) => request<LoginResponse>('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  me: () => request<SessionUser>('/auth/me'),
  dashboard: () => request<DashboardSummary>('/dashboard/summary'),
};
