import { Button, Card, CardContent, CardHeader, CardTitle, Separator } from '@pharmaplex/ui';
import { Link } from '@tanstack/react-router';
import { ShoppingCart, Trash2 } from 'lucide-react';
import { PageHeader } from '../routes/placeholder';
import { FREE_DELIVERY_FROM, naira, productById } from './data';
import { EmptyState, ProductArt, QtyStepper, RxBadge } from './parts';
import { cartTotals, usePreview, usePricing } from './store';

export function PreviewCartPage() {
  const { state, dispatch } = usePreview();
  const { unitPrice, group } = usePricing();
  const { subtotal } = cartTotals(state.cart, unitPrice, 'pickup');
  const needsRx = state.cart.some((l) => productById(l.productId)?.rx);

  if (state.cart.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Your cart" lead="Review your items, then choose delivery or pick-up." />
        <EmptyState
          icon={ShoppingCart}
          text="Your cart is empty."
          action={
            <Button asChild>
              <Link to="/shop">Browse the shop</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Your cart"
        lead={
          group
            ? `Ordering at your ${group.toLowerCase()} prices.`
            : 'Review your items, then choose delivery or pick-up.'
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card className="py-2">
          <CardContent className="divide-y divide-border px-4">
            {state.cart.map((l) => {
              const p = productById(l.productId);
              if (!p) return null;
              const step = group ? p.moq : 1;
              return (
                <div key={l.productId} className="flex items-center gap-3 py-3">
                  <ProductArt product={p} className="size-16 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{p.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {p.pack} · {naira(unitPrice(p.id))} each
                    </p>
                    {p.rx && <RxBadge />}
                  </div>
                  <QtyStepper
                    value={l.qty}
                    min={step}
                    step={step}
                    onChange={(qty) => dispatch({ type: 'cart.set', productId: p.id, qty })}
                  />
                  <p className="hidden w-24 text-right font-semibold sm:block">{naira(unitPrice(p.id) * l.qty)}</p>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => dispatch({ type: 'cart.set', productId: p.id, qty: 0 })}
                  >
                    <Trash2 />
                  </Button>
                </div>
              );
            })}
          </CardContent>
        </Card>
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="font-semibold">{naira(subtotal)}</span>
            </div>
            {!group && (
              <p className="text-muted-foreground">
                {subtotal >= FREE_DELIVERY_FROM
                  ? 'Free delivery on this order.'
                  : `Free delivery from ${naira(FREE_DELIVERY_FROM)}.`}
              </p>
            )}
            {needsRx && (
              <p className="rounded-md bg-sky-50 p-2 text-sky-950">
                Your cart has prescription medicines. You'll upload the prescription at checkout.
              </p>
            )}
            <Separator />
            <Button asChild className="w-full" size="lg">
              <Link to="/checkout">{group ? 'Continue to order' : 'Checkout'}</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
