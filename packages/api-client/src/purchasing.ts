import {
  catalogueItemSchema,
  type SaveCatalogueItem,
  supplierComparisonSchema,
  type SupplierRating,
  supplierScorecardSchema,
} from '@pharmaplex/contracts';
import type { ApiClient } from './client';

/** Supplier catalogues, ratings and comparison for purchase orders. */
export const purchasingApi = (client: ApiClient) => ({
  scorecards: () => client.get('/suppliers/scorecards', { schema: supplierScorecardSchema.array() }),
  catalogue: (supplierId: string) =>
    client.get(`/suppliers/${supplierId}/catalogue`, { schema: catalogueItemSchema.array() }),
  saveItem: (supplierId: string, productId: string, body: SaveCatalogueItem) =>
    client.request<null>('PUT', `/suppliers/${supplierId}/catalogue/${productId}`, body, {}),
  removeItem: (supplierId: string, productId: string) =>
    client.delete<null>(`/suppliers/${supplierId}/catalogue/${productId}`),
  rate: (supplierId: string, body: SupplierRating) =>
    client.patch(`/suppliers/${supplierId}/rating`, body, { schema: supplierScorecardSchema }),
  compare: (productIds: string[]) =>
    client.get(`/purchasing/compare?productIds=${productIds.join(',')}`, { schema: supplierComparisonSchema }),
});
