import type {
  BulkVisibility,
  CatalogueRow,
  CommerceSettings,
  ProductVisibility,
  SavePrice,
} from '@pharmaplex/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { v1 } from '../../app/api';

const KEY = ['commerce'] as const;

export const useCatalogue = (q: string) =>
  useQuery({
    queryKey: [...KEY, 'catalogue', q],
    queryFn: async () =>
      (await v1.get<CatalogueRow[]>(`/commerce/catalogue${q ? `?q=${encodeURIComponent(q)}` : ''}`)).data,
  });

export const useCommerceSettings = () =>
  useQuery({
    queryKey: [...KEY, 'settings'],
    queryFn: async () => (await v1.get<CommerceSettings>('/commerce/settings')).data,
  });

function useRefresh() {
  const client = useQueryClient();
  return () => void client.invalidateQueries({ queryKey: KEY });
}

export function useSetVisibility() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, change }: { id: string; change: ProductVisibility }) =>
      void (await v1.patch(`/commerce/catalogue/${id}`, change)),
    onSuccess: refresh,
  });
}

export function useBulkVisibility() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (body: BulkVisibility) => void (await v1.post('/commerce/catalogue/bulk', body)),
    onSuccess: refresh,
  });
}

export function useSavePrice() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({
      channel,
      productId,
      body,
    }: {
      channel: 'retail' | 'wholesale';
      productId: string;
      body: SavePrice | null;
    }) =>
      void (body
        ? await v1.request('PUT', `/commerce/prices/${channel}/${productId}`, body, {})
        : await v1.delete(`/commerce/prices/${channel}/${productId}`)),
    onSuccess: refresh,
  });
}

export function useSaveCommerceSettings() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (s: CommerceSettings) => (await v1.patch<CommerceSettings>('/commerce/settings', s)).data,
    onSuccess: refresh,
  });
}
