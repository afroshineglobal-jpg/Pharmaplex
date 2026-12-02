import type { OrderDto, OrderStatusCode } from '@pharmaplex/contracts';
import { Badge, cn } from '@pharmaplex/ui';
import { Check } from 'lucide-react';

export const STATUS_TEXT: Record<OrderStatusCode, string> = {
  PENDING_PAYMENT: 'Waiting for payment',
  PENDING_RX: 'Pharmacist checking your prescription',
  CONFIRMED: 'Confirmed',
  PICKING: 'Being prepared',
  READY: 'Ready',
  OUT_FOR_DELIVERY: 'On its way',
  COMPLETED: 'Done',
  CANCELLED: 'Cancelled',
  REJECTED: 'Prescription not accepted',
};

export function OrderBadge({ status }: { status: OrderStatusCode }) {
  const stopped = status === 'CANCELLED' || status === 'REJECTED';
  return (
    <Badge
      variant="secondary"
      className={
        stopped
          ? 'bg-muted text-muted-foreground'
          : status === 'COMPLETED'
            ? 'bg-emerald-100 text-emerald-900'
            : 'bg-sky-100 text-sky-900'
      }
    >
      {STATUS_TEXT[status]}
    </Badge>
  );
}

/** Where the order is on its way: the steps for collection or delivery. */
export function OrderSteps({ order }: { order: OrderDto }) {
  const steps: { key: OrderStatusCode; label: string }[] = [
    { key: 'CONFIRMED', label: 'Order confirmed' },
    { key: 'PICKING', label: 'Being prepared' },
    { key: 'READY', label: order.fulfilment === 'PICKUP' ? `Ready at ${order.location.name}` : 'Packed' },
    ...(order.fulfilment === 'DELIVERY' ? [{ key: 'OUT_FOR_DELIVERY' as const, label: 'On its way' }] : []),
    { key: 'COMPLETED', label: order.fulfilment === 'PICKUP' ? 'Collected' : 'Delivered' },
  ];
  const reached = new Set(order.history.map((h) => h.status));
  return (
    <ol className="space-y-3">
      {steps.map((s) => {
        const done = reached.has(s.key);
        return (
          <li key={s.key} className="flex items-center gap-3">
            <span
              className={cn(
                'grid size-7 shrink-0 place-items-center rounded-full border text-xs',
                done ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground',
              )}
            >
              {done ? <Check className="size-4" /> : null}
            </span>
            <span className={done ? 'font-medium' : 'text-muted-foreground'}>{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
