import type { ShopProduct } from '@pharmaplex/contracts';
import { Badge, Button, cn } from '@pharmaplex/ui';
import { Minus, Plus } from 'lucide-react';
import { PackArt } from './pack-art';
import { shopPath } from './shop-api';

/** The URL of a product photo (public, cached for good). */
export const imageUrl = (id: string) => `/api/v1${shopPath(`/images/${id}`)}`;

/** The product's main photo, or a drawn pack when it has none. */
export function ProductArt({
  product,
  className,
  imageId,
}: {
  product: Pick<ShopProduct, 'name' | 'strength' | 'dosageForm' | 'category' | 'imageIds'>;
  className?: string;
  /** Show this photo instead of the main one */
  imageId?: string;
}) {
  const id = imageId ?? product.imageIds[0];
  if (id) {
    return (
      <div className={cn('overflow-hidden rounded-xl bg-white', className)}>
        <img src={imageUrl(id)} alt={product.name} loading="lazy" className="size-full object-contain" />
      </div>
    );
  }
  return (
    <div className={cn('overflow-hidden rounded-xl', className)}>
      <PackArt {...product} className="size-full" />
    </div>
  );
}

export function RxBadge({ drugClass }: { drugClass: string }) {
  if (drugClass === 'OTC') return null;
  return (
    <Badge variant="secondary" className="bg-sky-100 text-sky-800">
      {drugClass === 'POM' ? 'Prescription' : 'Prescription · pharmacist check'}
    </Badge>
  );
}

export function QtyStepper({
  value,
  onChange,
  min = 1,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
}) {
  return (
    <div className="inline-flex items-center rounded-md border border-border">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label="Less"
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        <Minus />
      </Button>
      <span className="w-10 text-center text-sm tabular-nums">{value}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label="More"
        onClick={() => onChange(value + 1)}
      >
        <Plus />
      </Button>
    </div>
  );
}

export const packLabel = (p: Pick<ShopProduct, 'packSize' | 'unitName'>) =>
  p.packSize > 1 ? `Pack of ${p.packSize} ${p.unitName}${p.packSize > 1 ? 's' : ''}` : `1 ${p.unitName}`;

/** The API's message, or a plain fallback. */
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again');
