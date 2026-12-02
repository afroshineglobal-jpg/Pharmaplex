import { Button, Card, CardContent, Skeleton } from '@pharmaplex/ui';
import { Link } from '@tanstack/react-router';
import { ShoppingCart, Trash2 } from 'lucide-react';
import { PageHeader } from '../../routes/placeholder';
import { cart } from './cart';
import { packLabel, ProductArt, QtyStepper, RxBadge } from './parts';
import { useMoney } from './shop-api';
import { useCartProducts } from './use-cart-products';

/** /cart */
export function CartPage() {
  const money = useMoney();
  const { items, loading, missing } = useCartProducts();
  const subtotal = items.reduce((s, i) => s + BigInt(i.product.packPriceKobo) * BigInt(i.packs), 0n);

  if (loading) return <Skeleton className="h-60 w-full" />;
  if (!items.length) {
    return (
      <div className="space-y-6">
        <PageHeader title="Your cart" lead="Nothing here yet." />
        <Button asChild>
          <Link to="/shop">
            <ShoppingCart /> Browse the shop
          </Link>
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <PageHeader title="Your cart" lead="Tax and the branch that fills your order are shown at checkout." />
      {missing.length > 0 && (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          {missing.length === 1 ? 'One item is' : `${missing.length} items are`} no longer sold online and{' '}
          {missing.length === 1 ? 'was' : 'were'} left out.
        </p>
      )}
      <div className="grid gap-6 md:grid-cols-[1fr_320px]">
        <Card>
          <CardContent className="divide-y divide-border pt-2">
            {items.map(({ product: p, packs }) => (
              <div key={p.id} className="flex items-center gap-4 py-4">
                <ProductArt product={p} className="size-16 shrink-0" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-medium">{p.name}</div>
                  <div className="text-xs text-muted-foreground">{packLabel(p)}</div>
                  <RxBadge drugClass={p.drugClass} />
                </div>
                <QtyStepper value={packs} onChange={(n) => cart.set(p.id, n)} />
                <div className="w-24 text-right tabular-nums">{money(BigInt(p.packPriceKobo) * BigInt(packs))}</div>
                <Button variant="ghost" size="icon" aria-label={`Remove ${p.name}`} onClick={() => cart.remove(p.id)}>
                  <Trash2 />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card className="h-fit">
          <CardContent className="space-y-4 pt-6">
            <div className="flex justify-between font-semibold">
              <span>Subtotal</span>
              <span className="tabular-nums">{money(subtotal)}</span>
            </div>
            <Button asChild className="w-full">
              <Link to="/checkout">Checkout</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
