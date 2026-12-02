import type { OrderStatusCode } from '@pharmaplex/contracts';
import { Badge } from '@pharmaplex/ui';

export const STATUS_LABEL: Record<OrderStatusCode, string> = {
  PENDING_PAYMENT: 'Awaiting payment',
  PENDING_RX: 'Awaiting pharmacist',
  CONFIRMED: 'Confirmed',
  PICKING: 'Picking',
  READY: 'Ready',
  OUT_FOR_DELIVERY: 'Out for delivery',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  REJECTED: 'Prescription rejected',
};

const TONE: Partial<Record<OrderStatusCode, string>> = {
  PENDING_PAYMENT: 'bg-amber-100 text-amber-900',
  PENDING_RX: 'bg-sky-100 text-sky-900',
  CONFIRMED: 'bg-emerald-100 text-emerald-900',
  PICKING: 'bg-emerald-100 text-emerald-900',
  READY: 'bg-emerald-200 text-emerald-950',
  OUT_FOR_DELIVERY: 'bg-violet-100 text-violet-900',
  CANCELLED: 'bg-muted text-muted-foreground',
  REJECTED: 'bg-red-100 text-red-900',
};

export function StatusBadge({ status }: { status: OrderStatusCode }) {
  return (
    <Badge variant="secondary" className={TONE[status]}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}
