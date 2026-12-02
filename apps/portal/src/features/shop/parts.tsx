import type { ShopProduct } from '@pharmaplex/contracts';
import { Badge, Button, cn } from '@pharmaplex/ui';
import { Minus, Pill, Plus } from 'lucide-react';

const TINTS = [
  'bg-rose-50 text-rose-600',
  'bg-sky-50 text-sky-600',
  'bg-violet-50 text-violet-600',
  'bg-amber-50 text-amber-600',
  'bg-emerald-50 text-emerald-600',
];

/** A simple tile per product (no photos yet): the tint follows the category. */
export function ProductArt({ product, className }: { product: Pick<ShopProduct, 'category'>; className?: string }) {
  const tint = TINTS[[...product.category].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];
  return (
    <div className={cn('grid place-items-center rounded-xl', tint, className)} aria-hidden>
      <Pill className="size-1/3" strokeWidth={1.5} />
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
