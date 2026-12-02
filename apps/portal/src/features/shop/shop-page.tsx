import type { ShopProduct } from '@pharmaplex/contracts';
import { Button, Card, CardContent, cn, Input, Skeleton } from '@pharmaplex/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Search, ShoppingCart } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '../../routes/placeholder';
import { cart } from './cart';
import { packLabel, ProductArt, RxBadge } from './parts';
import { shopApi, shopPath, useMoney, useShopInfo } from './shop-api';

/** /shop: everything the company sells online, with search and categories. */
export function ShopPage() {
  const info = useShopInfo();
  const money = useMoney();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const products = useQuery({
    queryKey: ['shop-products', q, category],
    queryFn: async () =>
      (
        await shopApi.get<ShopProduct[]>(
          shopPath(`/products?${new URLSearchParams({ ...(q ? { q } : {}), ...(category ? { category } : {}) })}`),
        )
      ).data,
  });
  const [added, setAdded] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shop"
        lead={`Order from ${info.data?.name ?? 'the pharmacy'}: delivered, or ready to collect at a branch.`}
      />
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(text.trim());
        }}
      >
        <Input
          placeholder="Search medicines and health products"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit">
          <Search /> Search
        </Button>
      </form>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {['', ...(info.data?.categories ?? [])].map((c) => (
          <button
            key={c || 'all'}
            type="button"
            onClick={() => setCategory(c)}
            className={cn(
              'rounded-full px-3 py-1.5 text-sm whitespace-nowrap',
              category === c ? 'bg-primary text-primary-foreground' : 'bg-muted',
            )}
          >
            {c || 'All'}
          </button>
        ))}
      </div>
      {products.isPending ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-64" />
          ))}
        </div>
      ) : !products.data?.length ? (
        <p className="text-muted-foreground">Nothing found. Try another word.</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {products.data.map((p) => (
            <Card key={p.id} className="flex flex-col overflow-hidden">
              <Link to="/shop/$productId" params={{ productId: p.id }} className="block">
                <ProductArt product={p} className="aspect-square w-full rounded-none" />
              </Link>
              <CardContent className="flex flex-1 flex-col gap-2 pt-4">
                <Link
                  to="/shop/$productId"
                  params={{ productId: p.id }}
                  className="font-medium leading-tight hover:underline"
                >
                  {p.name}
                </Link>
                <p className="text-xs text-muted-foreground">{packLabel(p)}</p>
                <RxBadge drugClass={p.drugClass} />
                <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                  <span className="font-semibold tabular-nums">{money(p.packPriceKobo)}</span>
                  <Button
                    size="sm"
                    disabled={!p.inStock}
                    onClick={() => {
                      cart.add(p.id);
                      setAdded(p.id);
                    }}
                  >
                    <ShoppingCart /> {p.inStock ? (added === p.id ? 'Added' : 'Add') : 'Out of stock'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
