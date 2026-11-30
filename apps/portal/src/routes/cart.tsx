import { Button } from '@pharmaplex/ui';
import { Link } from '@tanstack/react-router';
import { ShoppingCart } from 'lucide-react';
import { ComingSoon, PageHeader } from './placeholder';

export function CartPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Your cart"
        lead="Review your items, add a prescription if needed, and choose delivery or pick-up."
      />
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-12 text-center">
        <ShoppingCart className="size-10 text-muted-foreground" aria-hidden />
        <p className="text-muted-foreground">Your cart is empty.</p>
        <Button asChild>
          <Link to="/shop">Browse the shop</Link>
        </Button>
      </div>
      <ComingSoon title="Checkout" phase="Commerce phase">
        Reservation of stock, prescription upload, delivery address and payment arrive with the Ordering, Fulfilment and
        Payments contexts.
      </ComingSoon>
    </div>
  );
}
