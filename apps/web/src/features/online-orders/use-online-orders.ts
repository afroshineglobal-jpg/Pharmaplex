import type { AdvanceOrder, OrderDto, RxQueueItem } from '@pharmaplex/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getToken } from '../../api';
import { v1 } from '../../app/api';

const KEY = ['online-orders'] as const;

export const useOnlineOrders = (status: string) =>
  useQuery({
    queryKey: [...KEY, status],
    queryFn: async () => (await v1.get<OrderDto[]>(`/online-orders${status ? `?status=${status}` : ''}`)).data,
    refetchInterval: 30_000,
  });

export const useRxQueue = () =>
  useQuery({
    queryKey: [...KEY, 'rx'],
    queryFn: async () => (await v1.get<RxQueueItem[]>('/online-orders/rx-queue')).data,
    refetchInterval: 30_000,
  });

function useRefresh() {
  const client = useQueryClient();
  return () => void client.invalidateQueries({ queryKey: KEY });
}

export function useAdvance() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: AdvanceOrder }) =>
      (await v1.post<OrderDto>(`/online-orders/${id}/advance`, body)).data,
    onSuccess: refresh,
  });
}

export function useCancelOrder() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) =>
      (await v1.post<OrderDto>(`/online-orders/${id}/cancel`, { reason })).data,
    onSuccess: refresh,
  });
}

export function useDecide() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, approve, note }: { id: string; approve: boolean; note?: string }) =>
      (await v1.post<OrderDto>(`/online-orders/reviews/${id}`, { approve, note })).data,
    onSuccess: refresh,
  });
}

/** The uploaded prescription as an object URL (it needs the staff token, so it is fetched, not linked). */
export async function prescriptionUrl(uploadId: string): Promise<{ url: string; mime: string }> {
  const res = await fetch(`/api/v1/online-orders/prescriptions/${uploadId}`, {
    headers: { authorization: `Bearer ${getToken() ?? ''}` },
  });
  if (!res.ok) throw new Error('Could not open the prescription');
  const blob = await res.blob();
  return { url: URL.createObjectURL(blob), mime: blob.type };
}
