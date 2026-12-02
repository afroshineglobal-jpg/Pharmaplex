import type { ShopProduct } from '@pharmaplex/contracts';
import { useQuery } from '@tanstack/react-query';
import { useCart } from './cart';
import { shopApi, shopPath } from './shop-api';

/** The cart's lines with their products (a product no longer sold online drops out). */
export function useCartProducts() {
  const lines = useCart();
  const ids = lines.map((l) => l.productId).sort();
  const q = useQuery({
    queryKey: ['shop-products-by-id', ids.join(',')],
    enabled: ids.length > 0,
    queryFn: async () => (await shopApi.get<ShopProduct[]>(shopPath(`/products?ids=${ids.join(',')}`))).data,
  });
  const byId = new Map((q.data ?? []).map((p) => [p.id, p]));
  return {
    lines,
    loading: ids.length > 0 && q.isPending,
    items: lines.flatMap((l) => (byId.has(l.productId) ? [{ ...l, product: byId.get(l.productId)! }] : [])),
    missing: q.data ? lines.filter((l) => !byId.has(l.productId)) : [],
  };
}
