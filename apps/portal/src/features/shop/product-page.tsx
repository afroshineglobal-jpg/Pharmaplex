import type { ShopProduct } from '@pharmaplex/contracts';
import { Button, Skeleton } from '@pharmaplex/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { ArrowLeft, ShoppingCart } from 'lucide-react';
import { useState } from 'react';
import { cart } from './cart';
import { packLabel, ProductArt, QtyStepper, RxBadge } from './parts';
import { shopApi, shopPath, useMoney } from './shop-api';

/** /shop/:productId */
export function ProductPage() {
  const { productId } = useParams({ from: '/shop/$productId' });
  const money = useMoney();
  const [packs, setPacks] = useState(1);
  const [added, setAdded] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const p = useQuery({
    queryKey: ['shop-product', productId],
    queryFn: async () => (await shopApi.get<ShopProduct>(shopPath(`/products/${productId}`))).data,
  });
  if (p.isPending) return <Skeleton className="h-96 w-full" />;
  if (!p.data) return <p className="text-muted-foreground">This product is not sold online.</p>;
  const x = p.data;
  return (
    <div className="space-y-6">
      <Link to="/shop" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to the shop
      </Link>
      <div className="grid gap-8 md:grid-cols-2">
        <div className="space-y-3">
          <ProductArt product={x} imageId={photo ?? undefined} className="aspect-square w-full border border-border" />
          {x.imageIds.length > 1 && (
            <div className="flex gap-2">
              {x.imageIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-label="Show this photo"
                  onClick={() => setPhoto(id)}
                  className={(photo ?? x.imageIds[0]) === id ? 'rounded-lg ring-2 ring-primary' : 'rounded-lg'}
                >
                  <ProductArt product={x} imageId={id} className="size-16 border border-border" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold">{x.name}</h1>
            <p className="text-muted-foreground">
              {x.genericName} · {x.dosageForm}
              {x.manufacturer ? ` · ${x.manufacturer}` : ''}
            </p>
          </div>
          <RxBadge drugClass={x.drugClass} />
          <p className="text-2xl font-semibold tabular-nums">{money(x.packPriceKobo)}</p>
          <p className="text-sm text-muted-foreground">{packLabel(x)}</p>
          {x.needsPrescription && (
            <p className="rounded-md bg-sky-50 p-3 text-sm text-sky-900">
              You will be asked for a photo of your prescription at checkout. A pharmacist checks it before your order
              is sent.
            </p>
          )}
          <div className="flex items-center gap-3">
            <QtyStepper value={packs} onChange={setPacks} />
            <Button
              disabled={!x.inStock}
              onClick={() => {
                cart.add(x.id, packs);
                setAdded(true);
              }}
            >
              <ShoppingCart /> {x.inStock ? 'Add to cart' : 'Out of stock'}
            </Button>
            {added && (
              <Link to="/cart" className="text-sm underline">
                Go to cart
              </Link>
            )}
          </div>
          {x.description && <p className="text-sm">{x.description}</p>}
          {x.uses && (
            <p className="text-sm">
              <span className="font-medium">Used for: </span>
              {x.uses}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
