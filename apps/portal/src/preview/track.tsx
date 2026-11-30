import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Label, Separator } from '@pharmaplex/ui';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { CheckCircle2, FileText } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '../routes/placeholder';
import { naira } from './data';
import { StaffAction, Steps } from './parts';
import { type Order, orderSteps, usePreview } from './store';

export function PreviewTrackPage() {
  const { order: orderId } = useSearch({ from: '/track' });
  const { state } = usePreview();
  const order = orderId ? state.orders.find((o) => o.id === orderId.trim().toUpperCase()) : undefined;
  return order ? <OrderStatus order={order} /> : <TrackForm notFound={!!orderId} />;
}

function TrackForm({ notFound }: { notFound: boolean }) {
  const { state } = usePreview();
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  return (
    <div className="max-w-md space-y-6">
      <PageHeader title="Track an order" lead="Enter the order number from your text message or email." />
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) void navigate({ to: '/track', search: { order: value.trim().toUpperCase() } });
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="order">Order number</Label>
          <Input id="order" placeholder="ORD-000123" value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
        <Button type="submit" className="w-full">
          Track
        </Button>
        {notFound && <p className="text-sm text-destructive">We couldn't find that order number.</p>}
      </form>
      {state.orders.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Your recent orders</p>
          {state.orders.map((o) => (
            <Link
              key={o.id}
              to="/track"
              search={{ order: o.id }}
              className="flex justify-between rounded-lg border border-border p-3 text-sm hover:bg-muted"
            >
              <span className="font-mono">{o.id}</span>
              <span className="text-muted-foreground">{orderSteps(o)[o.step]}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function OrderStatus({ order }: { order: Order }) {
  const { dispatch } = usePreview();
  const steps = orderSteps(order);
  const done = order.step === steps.length - 1;
  const isB2b = order.kind === 'b2b';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-accent p-4 text-accent-foreground">
        <CheckCircle2 className="size-6" aria-hidden />
        <p>
          <strong>Order {order.id}</strong>{' '}
          {order.step === 0 ? 'placed. We have sent the details by SMS.' : `· ${steps[order.step]}`}
        </p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Progress</CardTitle>
            </CardHeader>
            <CardContent>
              <Steps steps={steps} current={done ? steps.length : order.step} />
            </CardContent>
          </Card>
          {!done && (
            <StaffAction title="what happens next at the pharmacy">
              <span className="w-full text-amber-900">
                {order.needsRx && order.step === 0
                  ? 'A pharmacist reviews the prescription, then the customer is charged.'
                  : isB2b && order.step === 0
                    ? 'The order is checked against the credit limit and the facility licence.'
                    : 'Staff pick, pack and dispatch the order; the customer gets an SMS at each step.'}
              </span>
              <Button size="sm" onClick={() => dispatch({ type: 'order.advance', id: order.id })}>
                Move to “{steps[order.step + 1]}”
              </Button>
            </StaffAction>
          )}
        </div>
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Details <Badge variant="outline">{isB2b ? 'Business order' : 'Online order'}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <ul className="space-y-1">
              {order.lines.map((l) => (
                <li key={l.productId} className="flex justify-between gap-2">
                  <span>
                    {l.qty} × {l.name}
                  </span>
                  <span className="tabular-nums">{naira(l.unit * l.qty)}</span>
                </li>
              ))}
            </ul>
            <Separator />
            {order.deliveryFee > 0 && (
              <div className="flex justify-between">
                <span>Delivery</span>
                <span>{naira(order.deliveryFee)}</span>
              </div>
            )}
            <div className="flex justify-between font-semibold">
              <span>Total</span>
              <span>{naira(order.total)}</span>
            </div>
            <Separator />
            <dl className="grid grid-cols-[110px_1fr] gap-y-1">
              <dt className="text-muted-foreground">{order.fulfilment === 'delivery' ? 'Deliver to' : 'Pick up at'}</dt>
              <dd>{order.fulfilment === 'delivery' ? order.address : order.branch}</dd>
              {order.po && (
                <>
                  <dt className="text-muted-foreground">Your PO</dt>
                  <dd>{order.po}</dd>
                </>
              )}
              <dt className="text-muted-foreground">Payment</dt>
              <dd>{order.payment}</dd>
              {order.prescriptionFile && (
                <>
                  <dt className="text-muted-foreground">Prescription</dt>
                  <dd className="flex items-center gap-1">
                    <FileText className="size-4" aria-hidden /> {order.prescriptionFile}
                  </dd>
                </>
              )}
            </dl>
            <Button variant="outline" asChild className="w-full">
              <Link to={isB2b ? '/b2b' : '/account'}>{isB2b ? 'Business account' : 'My orders'}</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
