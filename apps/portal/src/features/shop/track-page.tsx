import type { OrderDto } from '@pharmaplex/contracts';
import { Button, Card, CardContent, CardHeader, CardTitle, Skeleton } from '@pharmaplex/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { PageHeader } from '../../routes/placeholder';
import { OrderBadge, OrderSteps } from './order-status';
import { errorText } from './parts';
import { shopApi, shopPath, useMoney, useShopSession } from './shop-api';
import { SignIn } from './sign-in';

/** /track?order=…: one order, as it moves. Also where the payment page sends the shopper back. */
export function TrackPage() {
  const { order: id } = useSearch({ from: '/track' });
  const session = useShopSession();
  if (!session) {
    return (
      <div className="space-y-6">
        <PageHeader title="Track an order" lead="Sign in with the phone number you ordered with." />
        <SignIn />
      </div>
    );
  }
  if (!id) return <OrderList />;
  return <OrderView id={id} />;
}

export function OrderList() {
  const money = useMoney();
  const orders = useQuery({
    queryKey: ['shop-orders'],
    queryFn: async () => (await shopApi.get<OrderDto[]>(shopPath('/orders'))).data,
  });
  return (
    <div className="space-y-6">
      <PageHeader title="Your orders" lead="Newest first." />
      {orders.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : !orders.data?.length ? (
        <p className="text-muted-foreground">
          No orders yet.{' '}
          <Link to="/shop" className="underline">
            Browse the shop
          </Link>
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {orders.data.map((o) => (
            <li key={o.id}>
              <Link
                to="/track"
                search={{ order: o.id }}
                className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-accent"
              >
                <span>
                  <span className="font-medium">{o.number}</span>
                  <span className="block text-sm text-muted-foreground">
                    {new Date(o.placedAt).toLocaleDateString()}
                  </span>
                </span>
                <OrderBadge status={o.status} />
                <span className="tabular-nums">{money(o.totalKobo)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OrderView({ id }: { id: string }) {
  const money = useMoney();
  const client = useQueryClient();
  const checked = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const order = useQuery({
    queryKey: ['shop-order', id],
    queryFn: async () => (await shopApi.get<OrderDto>(shopPath(`/orders/${id}`))).data,
    refetchInterval: 15_000,
  });
  // Back from the payment page: ask for the result now instead of waiting for the gateway.
  useEffect(() => {
    if (order.data?.status === 'PENDING_PAYMENT' && order.data.payment?.provider !== 'MANUAL' && !checked.current) {
      checked.current = true;
      void shopApi
        .post<OrderDto>(shopPath(`/orders/${id}/check-payment`), {})
        .then((r) => client.setQueryData(['shop-order', id], r.data))
        .catch(() => undefined);
    }
  }, [order.data, id, client]);

  const cancel = async () => {
    setError(null);
    try {
      client.setQueryData(
        ['shop-order', id],
        (await shopApi.post<OrderDto>(shopPath(`/orders/${id}/cancel`), {})).data,
      );
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (order.isPending) return <Skeleton className="h-80 w-full" />;
  if (!order.data) return <p className="text-muted-foreground">Order not found.</p>;
  const o = order.data;
  const address = o.address as Record<string, string | null> | null;
  return (
    <div className="space-y-6">
      <PageHeader title={`Order ${o.number}`} lead={`Placed ${new Date(o.placedAt).toLocaleString()}`} />
      <div className="grid gap-6 md:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              <OrderBadge status={o.status} />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {o.status === 'PENDING_PAYMENT' && o.payment?.checkoutUrl && (
              <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
                We have not received the payment yet.{' '}
                <a href={o.payment.checkoutUrl} className="font-medium underline">
                  Go to the payment page
                </a>
              </div>
            )}
            {o.status === 'PENDING_RX' && (
              <p className="rounded-md bg-sky-50 p-3 text-sm text-sky-900">
                A pharmacist is checking your prescription. We will send you an SMS once your order is confirmed.
              </p>
            )}
            {(o.status === 'CANCELLED' || o.status === 'REJECTED') && (
              <p className="rounded-md bg-muted p-3 text-sm">
                {o.cancelReason}
                {o.paymentStatus === 'REFUND_DUE' && ' Your payment will be refunded.'}
              </p>
            )}
            {!['CANCELLED', 'REJECTED', 'PENDING_PAYMENT'].includes(o.status) && <OrderSteps order={o} />}
            {o.payment?.instructions && o.paymentStatus !== 'PAID' && (
              <p className="text-sm text-muted-foreground">{o.payment.instructions}</p>
            )}
            {['PENDING_PAYMENT', 'PENDING_RX', 'CONFIRMED'].includes(o.status) && (
              <Button variant="outline" onClick={() => void cancel()}>
                Cancel this order
              </Button>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
          </CardContent>
        </Card>
        <Card className="h-fit">
          <CardContent className="space-y-3 pt-6 text-sm">
            {o.lines.map((l) => (
              <div key={l.id} className="flex justify-between gap-2">
                <span>
                  {l.packs} × {l.name}
                </span>
                <span className="tabular-nums">{money(l.amountKobo)}</span>
              </div>
            ))}
            <div className="flex justify-between border-t border-border pt-2 font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{money(o.totalKobo)}</span>
            </div>
            <p className="text-muted-foreground">
              {o.fulfilment === 'PICKUP'
                ? `Collect at ${o.location.name}${o.location.address ? `, ${o.location.address}` : ''}`
                : `Delivery to ${[address?.line1, address?.area, address?.state].filter(Boolean).join(', ')}`}
            </p>
            <p className="text-muted-foreground">
              {o.payment?.label} ·{' '}
              {o.paymentStatus === 'PAID' ? 'paid' : o.paymentStatus === 'REFUND_DUE' ? 'refund due' : 'not paid yet'}
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
