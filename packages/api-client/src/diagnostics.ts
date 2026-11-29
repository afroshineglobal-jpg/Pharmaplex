import { outboxStatsSchema, pingRecordedSchema, type RecordPing } from '@pharmaplex/contracts';
import type { ApiClient } from './client';

/** Calls for the diagnostics module (owner only). */
export const diagnosticsApi = (client: ApiClient) => ({
  outbox: () => client.get('/diagnostics/outbox', { schema: outboxStatsSchema }),
  recordPing: (body: RecordPing, idempotencyKey: string) =>
    client.post('/diagnostics/pings', body, { schema: pingRecordedSchema, idempotencyKey }),
});

/** TanStack Query keys, one place per resource so invalidation stays consistent. */
export const queryKeys = {
  diagnostics: {
    all: ['diagnostics'] as const,
    outbox: () => ['diagnostics', 'outbox'] as const,
  },
  meta: () => ['meta'] as const,
};
