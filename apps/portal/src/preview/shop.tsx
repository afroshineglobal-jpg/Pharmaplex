import { Badge, Button, Card, cn, Input } from '@pharmaplex/ui';
import { Link } from '@tanstack/react-router';
import { Check, Search, ShoppingCart } from 'lucide-react';
import { useMemo, useState } from 'react';
import { PageHeader } from '../routes/placeholder';
import { CATEGORIES, type Category, naira, PRODUCTS, type Product } from './data';
import { ProductArt, RxBadge } from './parts';
import { usePreview, usePricing } from './store';

export function PreviewShopPage() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category | null>(null);
  const { group } = usePricing();

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PRODUCTS.filter(
      (p) =>
        (!category || p.category === category) &&
        (!q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)),
    );
  }, [query, category]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shop"
        lead={
          group
            ? `Showing your ${group.toLowerCase()} prices. Order in packs or by the case.`
            : 'Medicines, vitamins, personal care and medical supplies.'
        }
      />
      <div className="relative max-w-xl">
        <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
        <Input
          className="pl-9"
          placeholder="Search by name or active ingredient"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search products"
        />
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {[null, ...CATEGORIES].map((c) => (
          <button
            key={c ?? 'all'}
            type="button"
            onClick={() => setCategory(c)}
            className={cn(
              'rounded-full px-3 py-1.5 text-sm whitespace-nowrap',
              category === c ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-accent',
            )}
          >
            {c ?? 'All'}
          </button>
        ))}
      </div>
      {items.length === 0 ? (
        <p className="text-muted-foreground">No products match “{query}”.</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {items.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        Controlled medicines are never sold online. Prescription medicines are reserved for you and dispensed after a
        pharmacist checks your prescription.
      </p>
    </div>
  );
}

function ProductCard({ product: p }: { product: Product }) {
  const { dispatch } = usePreview();
  const { unitPrice, group } = usePricing();
  const [added, setAdded] = useState(false);
  const qty = group ? p.moq : 1;

  return (
    <Card className="gap-0 overflow-hidden py-0">
      <Link to="/shop/$productId" params={{ productId: p.id }} className="block">
        <ProductArt product={p} className="aspect-square w-full rounded-none" />
      </Link>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="flex flex-wrap gap-1">
          {p.rx && <RxBadge />}
          {p.stock === 'Low stock' && <Badge variant="outline">Low stock</Badge>}
        </div>
        <Link
          to="/shop/$productId"
          params={{ productId: p.id }}
          className="line-clamp-2 text-sm leading-snug font-medium hover:underline"
        >
          {p.name}
        </Link>
        <p className="text-xs text-muted-foreground">{p.pack}</p>
        <div className="mt-auto flex items-end justify-between gap-2 pt-1">
          <div>
            <p className="font-semibold">{naira(unitPrice(p.id))}</p>
            {group && <p className="text-xs text-muted-foreground line-through">{naira(p.price)}</p>}
          </div>
          <Button
            size="sm"
            variant={added ? 'secondary' : 'default'}
            onClick={() => {
              dispatch({ type: 'cart.add', productId: p.id, qty });
              setAdded(true);
              setTimeout(() => setAdded(false), 1200);
            }}
            aria-label={`Add ${p.name} to cart`}
          >
            {added ? <Check /> : <ShoppingCart />}
            {group ? `+${qty}` : 'Add'}
          </Button>
        </div>
      </div>
    </Card>
  );
}
