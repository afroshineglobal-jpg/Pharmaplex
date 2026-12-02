import { ApiClient } from '@pharmaplex/api-client';
import type { ShopCustomer, ShopInfo, ShopSession } from '@pharmaplex/contracts';
import { formatMoney } from '@pharmaplex/domain';
import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

/** The company this storefront sells for. One portal build per company (later per domain). */
export const TENANT = (import.meta.env.VITE_SHOP_TENANT as string | undefined) || 'demo-pharmacy';
export const shopPath = (p = '') => `/shop/${TENANT}${p}`;

// The shopper's session: kept in this browser for 30 days.
const KEY = 'ppx-shop-session';
const listeners = new Set<() => void>();
let cached: ShopSession | null | undefined;

function read(): ShopSession | null {
  if (cached !== undefined) return cached;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ShopSession | null;
    cached = s && new Date(s.expiresAt) > new Date() ? s : null;
  } catch {
    cached = null;
  }
  return cached;
}

export function saveSession(s: ShopSession | null) {
  cached = s;
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: the session lasts for this tab only.
  }
  listeners.forEach((l) => l());
}

export function updateCustomer(c: ShopCustomer) {
  const s = read();
  if (s) saveSession({ ...s, customer: c });
}

export const useShopSession = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => null,
  );

export const shopApi = new ApiClient({
  getToken: () => read()?.token ?? null,
  onUnauthorized: () => saveSession(null),
});

export const useShopInfo = () =>
  useQuery({
    queryKey: ['shop-info'],
    queryFn: async () => (await shopApi.get<ShopInfo>(shopPath())).data,
    staleTime: 60_000,
  });

/** Money in the shop's currency. */
export function useMoney() {
  const info = useShopInfo();
  return (minor: string | bigint) =>
    formatMoney(typeof minor === 'bigint' ? minor : BigInt(minor), info.data?.currency ?? 'USD');
}

/** Sends a prescription photo or PDF as the request body. */
export async function uploadPrescription(file: File): Promise<string> {
  const res = await fetch(`/api/v1${shopPath('/prescriptions')}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${read()?.token ?? ''}`, 'content-type': file.type },
    body: file,
  });
  const json = (await res.json().catch(() => null)) as { data?: { id: string }; error?: { message: string } } | null;
  if (!res.ok || !json?.data) throw new Error(json?.error?.message ?? 'Could not upload the file');
  return json.data.id;
}
