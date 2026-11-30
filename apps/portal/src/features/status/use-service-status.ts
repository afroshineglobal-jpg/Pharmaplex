import { metaApi, queryKeys } from '@pharmaplex/api-client';
import { useQuery } from '@tanstack/react-query';
import { v1 } from '../../app/api';

/** Whether the API answers; shown quietly in the footer. */
export function useServiceStatus() {
  return useQuery({
    queryKey: queryKeys.meta(),
    queryFn: async () => (await metaApi(v1).info()).data,
    refetchInterval: 60_000,
  });
}
