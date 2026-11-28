import type { SessionUser } from '@pharmaplex/contracts';

const KEY = 'pharmaplex.user';

/** Keep the signed-in person with the sign-in token (this tab only), for opening the till offline. */
export function rememberUser(user: SessionUser | null) {
  try {
    if (user) sessionStorage.setItem(KEY, JSON.stringify(user));
    else sessionStorage.removeItem(KEY);
  } catch { /* storage unavailable */ }
}

export function cachedUser(): SessionUser | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}
