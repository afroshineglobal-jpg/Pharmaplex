import type { OrderDto, OrderStatusCode } from '@pharmaplex/contracts';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  Input,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pharmaplex/ui';
import { MapPin, Store, Truck } from 'lucide-react';
import { useState } from 'react';
import { money } from '../../format';
import { SaveError } from '../settings/parts';
import { StatusBadge, STATUS_LABEL } from './parts';
import { useAdvance, useCancelOrder, useOnlineOrders } from './use-online-orders';

const VIEWS: { key: string; label: string; status: string }[] = [
  { key: 'todo', label: 'To do', status: 'PENDING_RX,CONFIRMED,PICKING,READY,OUT_FOR_DELIVERY' },
  { key: 'unpaid', label: 'Awaiting payment', status: 'PENDING_PAYMENT' },
  { key: 'done', label: 'Completed', status: 'COMPLETED' },
  { key: 'stopped', label: 'Cancelled', status: 'CANCELLED,REJECTED' },
  { key: 'all', label: 'All', status: '' },
];

/** Online selling → Orders: what the shop sold, for the branch to pick, pack and hand over. */
export function OnlineOrdersPage() {
  const [view, setView] = useState(VIEWS[0]!);
  const orders = useOnlineOrders(view.status);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = orders.data?.find((o) => o.id === openId) ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Online orders</h1>
        <p className="text-sm text-muted-foreground">
          Orders from the online shop. Stock is held for each one and leaves the branch when the order does.
        </p>
      </div>
      <nav className="flex gap-1 border-b border-border" aria-label="Order views">
        {VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            onClick={() => {
              setView(v);
              setOpenId(null);
            }}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm',
              v.key === view.key ? 'border-primary font-semibold' : 'border-transparent text-muted-foreground',
            )}
          >
            {v.label}
          </button>
        ))}
      </nav>
      <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
        <Card>
          <CardContent className="pt-6">
            {orders.isPending ? (
              <Skeleton className="h-60 w-full" />
            ) : !orders.data?.length ? (
              <p className="text-sm text-muted-foreground">No orders here.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.data.map((o) => (
                    <TableRow
                      key={o.id}
                      className={cn('cursor-pointer', o.id === openId && 'bg-accent')}
                      onClick={() => setOpenId(o.id)}
                    >
                      <TableCell>
                        <div className="font-medium">{o.number}</div>
                        <div className="text-xs text-muted-foreground">{new Date(o.placedAt).toLocaleString()}</div>
                      </TableCell>
                      <TableCell>
                        <div>{o.customer.name}</div>
                        <div className="text-xs text-muted-foreground">{o.customer.phone}</div>
                      </TableCell>
                      <TableCell>
                        <span className="flex items-center gap-1.5 text-sm">
                          {o.fulfilment === 'DELIVERY' ? <Truck className="size-4" /> : <Store className="size-4" />}
                          {o.location.name}
                        </span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={o.status} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{money(o.totalKobo)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        {open ? <OrderPanel key={open.id} order={open} /> : null}
      </div>
    </div>
  );
}

const NEXT: Partial<
  Record<OrderStatusCode, { to: 'PICKING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED'; label: string }[]>
> = {
  CONFIRMED: [{ to: 'PICKING', label: 'Start picking' }],
  PICKING: [{ to: 'READY', label: 'Packed and ready' }],
  OUT_FOR_DELIVERY: [{ to: 'COMPLETED', label: 'Delivered' }],
};

function OrderPanel({ order: o }: { order: OrderDto }) {
  const advance = useAdvance();
  const cancel = useCancelOrder();
  const [reason, setReason] = useState('');
  const steps =
    o.status === 'READY'
      ? [
          o.fulfilment === 'DELIVERY'
            ? { to: 'OUT_FOR_DELIVERY' as const, label: 'Hand to courier' }
            : { to: 'COMPLETED' as const, label: 'Collected by the customer' },
        ]
      : (NEXT[o.status] ?? []);
  const cancellable = ['PENDING_PAYMENT', 'PENDING_RX', 'CONFIRMED', 'PICKING', 'READY'].includes(o.status);
  const address = o.address as Record<string, string | null> | null;

  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          {o.number} <StatusBadge status={o.status} />
        </CardTitle>
        <CardDescription>
          {o.customer.name} · {o.customer.phone}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="flex items-start gap-2">
          {o.fulfilment === 'DELIVERY' ? <MapPin className="mt-0.5 size-4" /> : <Store className="mt-0.5 size-4" />}
          <div>
            {o.fulfilment === 'DELIVERY' && address ? (
              <>
                <div>{[address.line1, address.line2, address.area, address.state].filter(Boolean).join(', ')}</div>
                {address.landmark && <div className="text-muted-foreground">Near {address.landmark}</div>}
                <div className="text-muted-foreground">From {o.location.name}</div>
              </>
            ) : (
              <div>Collect at {o.location.name}</div>
            )}
          </div>
        </div>
        <ul className="divide-y divide-border rounded-md border border-border">
          {o.lines.map((l) => (
            <li key={l.id} className="flex justify-between gap-2 p-2">
              <span>
                {l.packs} × {l.name}
                {l.review && (
                  <span className="block text-xs text-muted-foreground">
                    Prescription: {l.review.status.toLowerCase()}
                    {l.review.timing === 'AFTER_DISPATCH' ? ' (checked after)' : ''}
                    {l.bypassReason ? ` · no prescription: ${l.bypassReason}` : ''}
                  </span>
                )}
              </span>
              <span className="tabular-nums">{money(l.amountKobo)}</span>
            </li>
          ))}
        </ul>
        <div className="space-y-1">
          <Row label="Subtotal" value={money(o.subtotalKobo)} />
          <Row label="Tax" value={money(o.taxKobo)} />
          <Row label="Total" value={money(o.totalKobo)} bold />
          <Row
            label="Payment"
            value={`${o.payment?.label ?? '—'} · ${o.paymentStatus === 'PAID' ? 'paid' : o.paymentStatus === 'REFUND_DUE' ? 'refund due' : 'not paid yet'}`}
          />
        </div>
        {o.note && <p className="rounded-md bg-muted p-2">Customer: {o.note}</p>}
        {o.staffNote && <p className="rounded-md bg-amber-50 p-2 text-amber-900">{o.staffNote}</p>}
        {o.cancelReason && <p className="text-muted-foreground">Reason: {o.cancelReason}</p>}
        {o.status === 'PENDING_RX' && (
          <p className="rounded-md bg-sky-50 p-2 text-sky-900">Waiting for a pharmacist: see Prescription reviews.</p>
        )}
        {steps.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {steps.map((s) => (
              <Button
                key={s.to}
                disabled={advance.isPending}
                onClick={() => advance.mutate({ id: o.id, body: { to: s.to } })}
              >
                {s.label}
              </Button>
            ))}
          </div>
        )}
        {cancellable && (
          <div className="flex gap-2">
            <Input placeholder="Reason to cancel" value={reason} onChange={(e) => setReason(e.target.value)} />
            <Button
              variant="outline"
              disabled={reason.trim().length < 3 || cancel.isPending}
              onClick={() => cancel.mutate({ id: o.id, reason })}
            >
              Cancel order
            </Button>
          </div>
        )}
        <SaveError error={advance.error ?? cancel.error} />
        <ol className="space-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
          {o.history.map((h, i) => (
            <li key={i}>
              {new Date(h.at).toLocaleString()} · {STATUS_LABEL[h.status]}
              {h.note ? ` · ${h.note}` : ''}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

const Row = ({ label, value, bold }: { label: string; value: string; bold?: boolean }) => (
  <div className={cn('flex justify-between', bold && 'font-semibold')}>
    <span className="text-muted-foreground">{label}</span>
    <span className="tabular-nums">{value}</span>
  </div>
);
