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
  identity: {
    all: ['identity'] as const,
    settings: () => ['identity', 'settings'] as const,
    roles: () => ['identity', 'roles'] as const,
    users: () => ['identity', 'users'] as const,
    locations: () => ['identity', 'locations'] as const,
    categories: () => ['identity', 'categories'] as const,
  },
  meta: () => ['meta'] as const,
};
