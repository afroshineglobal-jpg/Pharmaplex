import type { SessionUser } from '@pharmaplex/contracts';
import { useQuery } from '@tanstack/react-query';
import { api, getToken, setToken } from '../api';
import { rememberUser } from '../offline/session';

export const sessionKey = ['session'] as const;

/** The signed-in user, read once per page load (same call as the existing pages use). */
export function useSession() {
  return useQuery<SessionUser>({
    queryKey: sessionKey,
    queryFn: () => api.me(),
    enabled: getToken() !== null,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Signs out everywhere in this tab and goes back to the sign-in page. */
export function signOut() {
  setToken(null);
  rememberUser(null);
  window.location.hash = '#/';
  window.location.reload();
}
