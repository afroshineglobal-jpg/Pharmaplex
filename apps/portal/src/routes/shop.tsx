import { Input, Skeleton } from '@pharmaplex/ui';
import { Search } from 'lucide-react';
import { ComingSoon, PageHeader } from './placeholder';

export function ShopPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Shop" lead="Medicines, vitamins, personal care and medical supplies." />
      <div className="relative max-w-xl">
        <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
        <Input
          className="pl-9"
          placeholder="Search by name or active ingredient"
          disabled
          aria-label="Search products"
        />
      </div>
      <ComingSoon title="Catalogue and prices" phase="Commerce phase">
        Products, your price group, stock at the nearest branch and the prescription check appear here once the Ordering
        and Pricing contexts are built. Controlled medicines are never sold online.
      </ComingSoon>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4" aria-hidden>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="aspect-square w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/3" />
          </div>
        ))}
      </div>
    </div>
  );
}
