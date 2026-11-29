import { requestContextInfoSchema, serviceInfoSchema } from '@pharmaplex/contracts';
import type { ApiClient } from './client';

export const metaApi = (client: ApiClient) => ({
  info: () => client.get('/meta', { schema: serviceInfoSchema }),
  context: () => client.get('/meta/context', { schema: requestContextInfoSchema }),
});
