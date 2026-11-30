import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  Label,
  Separator,
} from '@pharmaplex/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { AlertTriangle, Building2, Lock, ShoppingCart, Store, Truck, Upload } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { PageHeader } from '../routes/placeholder';
import { BRANCHES, naira, productById } from './data';
import { BackLink, EmptyState, Field, PhoneSignIn, selectClass } from './parts';
import { cartTotals, creditUsed, newOrderId, type Order, usePreview, usePricing } from './store';

export function PreviewCheckoutPage() {
  const { state } = usePreview();
  const { group } = usePricing();

  if (state.cart.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Checkout" lead="Your cart is empty." />
        <EmptyState
          icon={ShoppingCart}
          text="Add something to your cart first."
          action={
            <Button asChild>
              <Link to="/shop">Browse the shop</Link>
            </Button>
          }
        />
      </div>
    );
  }
  return group ? <BusinessCheckout /> : <RetailCheckout />;
}

function Section({ n, title, children, done }: { n: number; title: string; children: ReactNode; done?: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <span
            className={cn(
              'grid size-6 place-items-center rounded-full text-xs',
              done ? 'bg-primary text-primary-foreground' : 'bg-muted',
            )}
          >
            {n}
          </span>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

function Choice({
  checked,
  onSelect,
  icon: Icon,
  title,
  text,
}: {
  checked: boolean;
  onSelect: () => void;
  icon: typeof Truck;
  title: string;
  text: string;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'flex w-full items-start gap-3 rounded-lg border p-3 text-left',
        checked ? 'border-primary bg-accent' : 'border-border hover:bg-muted',
      )}
      aria-pressed={checked}
    >
      <Icon className="mt-0.5 size-5 text-primary" aria-hidden />
      <span>
        <span className="block font-medium">{title}</span>
        <span className="block text-sm text-muted-foreground">{text}</span>
      </span>
    </button>
  );
}

function OrderLines() {
  const { state } = usePreview();
  const { unitPrice } = usePricing();
  return (
    <ul className="space-y-2 text-sm">
      {state.cart.map((l) => {
        const p = productById(l.productId);
        return (
          p && (
            <li key={l.productId} className="flex justify-between gap-2">
              <span>
                {l.qty} × {p.name}
              </span>
              <span className="tabular-nums">{naira(unitPrice(p.id) * l.qty)}</span>
            </li>
          )
        );
      })}
    </ul>
  );
}

const linesFor = (cart: { productId: string; qty: number }[], unitPrice: (id: string) => number) =>
  cart.flatMap((l) => {
    const p = productById(l.productId);
    return p ? [{ productId: p.id, name: p.name, qty: l.qty, unit: unitPrice(p.id) }] : [];
  });

function RetailCheckout() {
  const { state, dispatch } = usePreview();
  const { unitPrice } = usePricing();
  const navigate = useNavigate();
  const [fulfilment, setFulfilment] = useState<'delivery' | 'pickup'>('delivery');
  const [branch, setBranch] = useState<string>(BRANCHES[0]);
  const [address, setAddress] = useState('');
  const [prescription, setPrescription] = useState<string | null>(null);
  const [payment, setPayment] = useState('Card');
  const needsRx = state.cart.some((l) => productById(l.productId)?.rx);
  const totals = cartTotals(state.cart, unitPrice, fulfilment);
  const ready =
    !!state.customer && (fulfilment === 'pickup' || address.trim().length > 5) && (!needsRx || !!prescription);

  const place = () => {
    const order: Order = {
      id: newOrderId('retail'),
      kind: 'retail',
      placedAt: new Date().toISOString(),
      lines: linesFor(state.cart, unitPrice),
      ...totals,
      fulfilment,
      branch,
      address: fulfilment === 'delivery' ? address : undefined,
      payment,
      needsRx,
      prescriptionFile: prescription ?? undefined,
      step: 0,
    };
    dispatch({ type: 'order.place', order });
    void navigate({ to: '/track', search: { order: order.id } });
  };

  return (
    <div className="space-y-6">
      <BackLink to="/cart">Back to cart</BackLink>
      <PageHeader title="Checkout" lead="Four quick steps. You can track the order as soon as it's placed." />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Section n={1} title="Sign in" done={!!state.customer}>
            {state.customer ? (
              <p className="text-sm">
                Signed in as <strong>{state.customer.name}</strong> ({state.customer.phone}).
              </p>
            ) : (
              <div className="max-w-sm">
                <PhoneSignIn />
              </div>
            )}
          </Section>

          <Section n={2} title="Delivery or pick-up" done={fulfilment === 'pickup' || address.trim().length > 5}>
            <div className="grid gap-2 sm:grid-cols-2">
              <Choice
                checked={fulfilment === 'delivery'}
                onSelect={() => setFulfilment('delivery')}
                icon={Truck}
                title="Deliver to me"
                text="Same day in Lagos and Abuja when ordered before 2 pm."
              />
              <Choice
                checked={fulfilment === 'pickup'}
                onSelect={() => setFulfilment('pickup')}
                icon={Store}
                title="Pick up at a branch"
                text="Ready in about an hour. No delivery fee."
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="branch">{fulfilment === 'delivery' ? 'Nearest branch' : 'Pick-up branch'}</Label>
              <select id="branch" className={selectClass} value={branch} onChange={(e) => setBranch(e.target.value)}>
                {BRANCHES.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
            </div>
            {fulfilment === 'delivery' && (
              <Field
                id="address"
                label="Delivery address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="12 Admiralty Way, Lekki Phase 1, Lagos"
                autoComplete="street-address"
              />
            )}
          </Section>

          {needsRx && (
            <Section n={3} title="Prescription" done={!!prescription}>
              <p className="text-sm text-muted-foreground">
                Upload a photo or PDF of your prescription. A pharmacist checks it before we dispense, and calls you if
                anything is unclear.
              </p>
              <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-border p-4 hover:bg-muted">
                <Upload className="size-5 text-primary" aria-hidden />
                <span className="text-sm">{prescription ?? 'Choose a file (photo or PDF)'}</span>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  className="sr-only"
                  onChange={(e) => setPrescription(e.target.files?.[0]?.name ?? null)}
                />
              </label>
              <p className="text-xs text-muted-foreground">
                Preview: the file stays on your device and isn't uploaded.
              </p>
            </Section>
          )}

          <Section n={needsRx ? 4 : 3} title="Payment" done>
            <div className="grid gap-2 sm:grid-cols-3">
              {['Card', 'Bank transfer', fulfilment === 'delivery' ? 'Pay on delivery' : 'Pay at pick-up'].map((m) => (
                <Choice
                  key={m}
                  checked={payment === m}
                  onSelect={() => setPayment(m)}
                  icon={Lock}
                  title={m}
                  text={
                    m === 'Card'
                      ? 'Secure card payment'
                      : m === 'Bank transfer'
                        ? 'Transfer to a one-time account'
                        : 'Cash, card or transfer'
                  }
                />
              ))}
            </div>
            {needsRx && (
              <p className="text-sm text-muted-foreground">
                You are charged only after the pharmacist approves the prescription.
              </p>
            )}
          </Section>
        </div>

        <Card className="h-fit lg:sticky lg:top-24">
          <CardHeader>
            <CardTitle>Order summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <OrderLines />
            <Separator />
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{naira(totals.subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery</span>
                <span>{totals.deliveryFee ? naira(totals.deliveryFee) : 'Free'}</span>
              </div>
              <div className="flex justify-between pt-1 text-base font-semibold">
                <span>Total</span>
                <span>{naira(totals.total)}</span>
              </div>
            </div>
            <Button className="w-full" size="lg" disabled={!ready} onClick={place}>
              Place order
            </Button>
            {!ready && (
              <p className="text-xs text-muted-foreground">
                {!state.customer
                  ? 'Sign in to continue.'
                  : needsRx && !prescription
                    ? 'Add your prescription to continue.'
                    : 'Add a delivery address to continue.'}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function BusinessCheckout() {
  const { state, dispatch } = usePreview();
  const { unitPrice, group } = usePricing();
  const navigate = useNavigate();
  const business = state.business!;
  const sites = business.application.sites;
  const [site, setSite] = useState(sites[0] ?? '');
  const [po, setPo] = useState('');
  const [payment, setPayment] = useState<'account' | 'transfer'>('account');
  const totals = cartTotals(state.cart, unitPrice, 'pickup');
  const used = creditUsed(state.orders);
  const available = business.creditLimit - used;
  const overLimit = payment === 'account' && totals.total > available;
  const belowMoq = state.cart.filter((l) => {
    const p = productById(l.productId);
    return p && l.qty < p.moq;
  });
  const ready = !!site && !overLimit && belowMoq.length === 0;

  const place = () => {
    const order: Order = {
      id: newOrderId('b2b'),
      kind: 'b2b',
      placedAt: new Date().toISOString(),
      lines: linesFor(state.cart, unitPrice),
      ...totals,
      fulfilment: 'delivery',
      branch: 'Central warehouse, Ikeja',
      address: site,
      site,
      po: po.trim() || undefined,
      payment: payment === 'account' ? `On account (${business.terms})` : 'Bank transfer',
      needsRx: false,
      step: 0,
      paid: payment === 'transfer',
    };
    dispatch({ type: 'order.place', order });
    void navigate({ to: '/track', search: { order: order.id } });
  };

  return (
    <div className="space-y-6">
      <BackLink to="/cart">Back to cart</BackLink>
      <PageHeader
        title="Place a business order"
        lead={`${business.application.orgName} · ${group} prices · ${business.terms} terms`}
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Section n={1} title="Deliver to" done={!!site}>
            <div className="space-y-1.5">
              <Label htmlFor="site">Delivery site</Label>
              <select id="site" className={selectClass} value={site} onChange={(e) => setSite(e.target.value)}>
                {sites.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            <Field
              id="po"
              label="Your purchase order number (optional)"
              value={po}
              onChange={(e) => setPo(e.target.value)}
              placeholder="PO-2026-0412"
              hint="Printed on the delivery note and invoice."
            />
          </Section>

          <Section n={2} title="Payment" done={!overLimit}>
            <div className="grid gap-2 sm:grid-cols-2">
              <Choice
                checked={payment === 'account'}
                onSelect={() => setPayment('account')}
                icon={Building2}
                title={`On account, ${business.terms}`}
                text={`Available credit ${naira(available)} of ${naira(business.creditLimit)}`}
              />
              <Choice
                checked={payment === 'transfer'}
                onSelect={() => setPayment('transfer')}
                icon={Lock}
                title="Pay now by transfer"
                text="Doesn't use your credit limit."
              />
            </div>
            {overLimit && (
              <div className="flex gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                <AlertTriangle className="size-5 shrink-0" aria-hidden />
                This order is {naira(totals.total - available)} over your available credit. Pay now, reduce the order,
                or ask your account manager for a higher limit.
              </div>
            )}
          </Section>
          {belowMoq.length > 0 && (
            <p className="text-sm text-destructive">
              Some items are below the minimum order quantity. Adjust them in your cart.
            </p>
          )}
        </div>

        <Card className="h-fit lg:sticky lg:top-24">
          <CardHeader>
            <CardTitle>Order summary</CardTitle>
            <CardDescription>Delivered free from the central warehouse.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <OrderLines />
            <Separator />
            <div className="flex justify-between text-base font-semibold">
              <span>Total</span>
              <span>{naira(totals.total)}</span>
            </div>
            <Button className="w-full" size="lg" disabled={!ready} onClick={place}>
              Place order
            </Button>
            <p className="text-xs text-muted-foreground">
              Prescription-only items are supplied against the facility licence on file. Controlled medicines are
              ordered through your account manager, not online.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
