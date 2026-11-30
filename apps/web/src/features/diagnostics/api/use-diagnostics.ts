import { diagnosticsApi, newIdempotencyKey, queryKeys } from '@pharmaplex/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { v1 } from '../../../app/api';

const diagnostics = diagnosticsApi(v1);

/** Outbox numbers and recent pings, refreshed every 3 seconds while the page is open. */
export function useOutboxStats() {
  return useQuery({
    queryKey: queryKeys.diagnostics.outbox(),
    queryFn: async () => (await diagnostics.outbox()).data,
    refetchInterval: 3_000,
  });
}

/**
 * Records a diagnostic ping. One idempotency key per click: if the request is
 * retried after a lost answer, the server returns the first result.
 */
export function useRecordPing() {
  const client = useQueryClient();
  const key = useRef<string | null>(null);
  return useMutation({
    mutationFn: async (note: string | null) => {
      key.current ??= newIdempotencyKey();
      return (await diagnostics.recordPing({ note: note ?? undefined }, key.current)).data;
    },
    onSettled: () => {
      key.current = null;
      void client.invalidateQueries({ queryKey: queryKeys.diagnostics.all });
    },
  });
}
