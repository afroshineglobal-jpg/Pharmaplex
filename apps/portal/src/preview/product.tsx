import { Badge, Button, Card, CardContent } from '@pharmaplex/ui';
import { Link, useParams } from '@tanstack/react-router';
import { FileText, ShieldCheck, ShoppingCart, Truck } from 'lucide-react';
import { useState } from 'react';
import { NotFoundPage } from '../routes/not-found';
import { naira, productById } from './data';
import { BackLink, ProductArt, QtyStepper, RxBadge } from './parts';
import { usePreview, usePricing } from './store';

export function PreviewProductPage() {
  const { productId } = useParams({ from: '/shop/$productId' });
  const product = productById(productId);
  const { dispatch } = usePreview();
  const { unitPrice, group } = usePricing();
  const [qty, setQty] = useState(group && product ? product.moq : 1);
  const [added, setAdded] = useState(false);

  if (!product) return <NotFoundPage />;
  const min = group ? product.moq : 1;

  return (
    <div className="space-y-6">
      <BackLink to="/shop">Back to the shop</BackLink>
      <div className="grid gap-8 md:grid-cols-2">
        <ProductArt product={product} className="aspect-square w-full max-w-md" />
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">{product.category}</Badge>
            {product.rx && <RxBadge />}
            <Badge variant="outline" className={product.stock === 'Low stock' ? 'text-warning' : 'text-success'}>
              {product.stock} at Lekki Phase 1
            </Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{product.name}</h1>
          <p className="text-muted-foreground">{product.pack}</p>
          <div>
            <p className="text-3xl font-bold">{naira(unitPrice(product.id))}</p>
            {group && (
              <p className="text-sm text-muted-foreground">
                Your {group.toLowerCase()} price · retail {naira(product.price)} · case of {product.casePack} · minimum
                order {product.moq}
              </p>
            )}
          </div>
          <p>{product.description}</p>
          {product.rx && (
            <Card className="border-sky-200 bg-sky-50 py-4">
              <CardContent className="flex gap-3 px-4 text-sm text-sky-950">
                <FileText className="size-5 shrink-0" aria-hidden />
                You'll upload your prescription at checkout. A pharmacist checks it before anything is dispensed, and
                you are not charged until it's approved.
              </CardContent>
            </Card>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <QtyStepper value={qty} onChange={setQty} min={min} step={group ? product.moq : 1} />
            <Button
              size="lg"
              onClick={() => {
                dispatch({ type: 'cart.add', productId: product.id, qty });
                setAdded(true);
              }}
            >
              <ShoppingCart /> Add to cart
            </Button>
            {added && (
              <Link to="/cart" className="text-sm font-medium text-primary hover:underline">
                Added. View cart →
              </Link>
            )}
          </div>
          <ul className="space-y-2 pt-2 text-sm text-muted-foreground">
            <li className="flex gap-2">
              <ShieldCheck className="size-4 text-primary" aria-hidden /> Batch-tracked from a licensed supplier
            </li>
            <li className="flex gap-2">
              <Truck className="size-4 text-primary" aria-hidden /> Delivery in Lagos and Abuja, or pick up at a branch
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
