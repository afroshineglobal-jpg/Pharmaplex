import type { AddressDto, OrderDto, ShopCustomer, ShopQuote } from '@pharmaplex/contracts';
import { ApiError } from '@pharmaplex/api-client';
import { Button, Card, CardContent, CardHeader, CardTitle, cn, Input, Label, Skeleton } from '@pharmaplex/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Check, Store, Truck, Upload } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { PageHeader } from '../../routes/placeholder';
import { AddressForm } from './address-form';
import { cart } from './cart';
import { errorText } from './parts';
import {
  shopApi,
  shopPath,
  updateCustomer,
  uploadPrescription,
  useMoney,
  useShopInfo,
  useShopSession,
} from './shop-api';
import { SignIn } from './sign-in';
import { useCartProducts } from './use-cart-products';

/** /checkout: delivery or collection, prescriptions, payment. */
export function CheckoutPage() {
  const session = useShopSession();
  const { items, loading } = useCartProducts();
  if (!session) {
    return (
      <div className="space-y-6">
        <PageHeader title="Checkout" lead="Sign in to place your order and follow it." />
        <SignIn />
      </div>
    );
  }
  if (loading) return <Skeleton className="h-60 w-full" />;
  if (!items.length) {
    return (
      <div className="space-y-6">
        <PageHeader title="Checkout" lead="Your cart is empty." />
        <Button asChild>
          <Link to="/shop">Browse the shop</Link>
        </Button>
      </div>
    );
  }
  return (
    <Checkout customer={session.customer} lines={items.map((i) => ({ productId: i.productId, packs: i.packs }))} />
  );
}

function Checkout({ customer, lines }: { customer: ShopCustomer; lines: { productId: string; packs: number }[] }) {
  const info = useShopInfo();
  const money = useMoney();
  const navigate = useNavigate();
  const [fulfilment, setFulfilment] = useState<'DELIVERY' | 'PICKUP'>('DELIVERY');
  const [addressId, setAddressId] = useState<string | null>(null);
  const [locationId, setLocationId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [prescriptions, setPrescriptions] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [email, setEmail] = useState(customer.email ?? '');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);

  const addresses = useQuery({
    queryKey: ['shop-addresses', customer.id],
    queryFn: async () => (await shopApi.get<AddressDto[]>(shopPath('/addresses'))).data,
  });
  // With no saved address, the form opens by itself, once.
  const opened = useRef(false);
  useEffect(() => {
    if (!addressId && addresses.data?.length) setAddressId(addresses.data[0]!.id);
    if (addresses.data && addresses.data.length === 0 && !opened.current) {
      opened.current = true;
      setAdding(true);
    }
  }, [addresses.data, addressId]);
  useEffect(() => {
    if (!locationId && info.data?.branches.length) setLocationId(info.data.branches[0]!.id);
    if (!accountId && info.data?.payment.length) setAccountId(info.data.payment[0]!.accountId);
  }, [info.data, locationId, accountId]);

  const target = fulfilment === 'DELIVERY' ? addressId : locationId;
  const quote = useQuery({
    queryKey: ['shop-quote', JSON.stringify(lines), fulfilment, target],
    enabled: !!target,
    retry: false,
    queryFn: async () =>
      (
        await shopApi.post<ShopQuote>(shopPath('/quote'), {
          lines,
          fulfilment,
          ...(fulfilment === 'DELIVERY' ? { addressId } : { locationId }),
        })
      ).data,
  });

  const account = info.data?.payment.find((p) => p.accountId === accountId);
  const needsEmail = account && account.provider !== 'MANUAL';
  const rxLines = quote.data?.lines.filter((l) => l.rxRequirement !== 'NONE') ?? [];
  const rxReady = rxLines.every((l) =>
    l.rxRequirement === 'REASON_REQUIRED'
      ? !!prescriptions[l.productId] || (reasons[l.productId]?.trim().length ?? 0) >= 3
      : !!prescriptions[l.productId],
  );

  const upload = async (productId: string, file: File | undefined) => {
    if (!file) return;
    setUploading(productId);
    setError(null);
    try {
      const id = await uploadPrescription(file);
      setPrescriptions((p) => ({ ...p, [productId]: id }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setUploading(null);
    }
  };

  const place = async () => {
    setPlacing(true);
    setError(null);
    try {
      if (needsEmail && email !== (customer.email ?? '')) {
        updateCustomer(
          (
            await shopApi.patch<ShopCustomer>(shopPath('/me'), {
              firstName: customer.firstName,
              lastName: customer.lastName,
              email,
            })
          ).data,
        );
      }
      const base = `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}`;
      const order = (
        await shopApi.post<OrderDto>(shopPath('/orders'), {
          lines,
          fulfilment,
          ...(fulfilment === 'DELIVERY' ? { addressId } : { locationId }),
          prescriptions,
          bypassReasons: Object.fromEntries(
            Object.entries(reasons).filter(([id, r]) => r.trim().length >= 3 && !prescriptions[id]),
          ),
          paymentAccountId: accountId,
          returnUrl: `${base}/track?order={order}`,
          note: note || null,
        })
      ).data;
      cart.clear();
      if (order.payment?.checkoutUrl) window.location.assign(order.payment.checkoutUrl);
      else void navigate({ to: '/track', search: { order: order.id } });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPlacing(false);
    }
  };

  const quoteError =
    quote.error instanceof ApiError ? quote.error.message : quote.error ? errorText(quote.error) : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Checkout" lead={`Signed in as ${customer.firstName} ${customer.lastName}`.trim()} />
      <div className="grid gap-6 md:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Section n={1} title="Delivery or collection">
            <div className="grid gap-3 sm:grid-cols-2">
              <Choice
                checked={fulfilment === 'DELIVERY'}
                onSelect={() => setFulfilment('DELIVERY')}
                icon={<Truck />}
                title="Deliver to me"
                text="From the nearest branch that has everything"
              />
              <Choice
                checked={fulfilment === 'PICKUP'}
                onSelect={() => setFulfilment('PICKUP')}
                icon={<Store />}
                title="Collect at a branch"
                text="We tell you by SMS when it is ready"
              />
            </div>
            {fulfilment === 'DELIVERY' ? (
              <div className="space-y-2">
                {addresses.data?.map((a) => (
                  <label key={a.id} className="flex items-start gap-2 rounded-md border border-border p-3 text-sm">
                    <input
                      type="radio"
                      name="address"
                      checked={addressId === a.id}
                      onChange={() => setAddressId(a.id)}
                    />
                    <span>
                      {[a.line1, a.area, a.state].filter(Boolean).join(', ')}
                      {a.landmark && <span className="block text-muted-foreground">Near {a.landmark}</span>}
                    </span>
                  </label>
                ))}
                {adding ? (
                  <AddressForm
                    onSaved={(a) => {
                      setAdding(false);
                      setAddressId(a.id);
                      void addresses.refetch();
                    }}
                    onCancel={addresses.data?.length ? () => setAdding(false) : undefined}
                  />
                ) : (
                  <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
                    Add an address
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {info.data?.branches.map((b) => (
                  <label key={b.id} className="flex items-start gap-2 rounded-md border border-border p-3 text-sm">
                    <input
                      type="radio"
                      name="branch"
                      checked={locationId === b.id}
                      onChange={() => setLocationId(b.id)}
                    />
                    <span>
                      <span className="font-medium">{b.name}</span>
                      <span className="block text-muted-foreground">
                        {[b.address, b.openingHours].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </Section>

          {rxLines.length > 0 && (
            <Section n={2} title="Prescriptions">
              <p className="text-sm text-muted-foreground">
                {info.data?.rxMode === 'STRICT'
                  ? 'A pharmacist checks each prescription before your order is sent.'
                  : 'Your order goes ahead; a pharmacist checks the prescription too.'}
              </p>
              {rxLines.map((l) => (
                <div key={l.productId} className="space-y-2 rounded-md border border-border p-3">
                  <div className="font-medium">{l.name}</div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md border px-3 py-1.5',
                        prescriptions[l.productId] && 'border-emerald-500 text-emerald-700',
                      )}
                    >
                      {prescriptions[l.productId] ? <Check className="size-4" /> : <Upload className="size-4" />}
                      {uploading === l.productId
                        ? 'Uploading…'
                        : prescriptions[l.productId]
                          ? 'Prescription attached'
                          : 'Upload a photo or PDF'}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="sr-only"
                      onChange={(e) => void upload(l.productId, e.target.files?.[0])}
                    />
                  </label>
                  {l.rxRequirement === 'REASON_REQUIRED' && !prescriptions[l.productId] && (
                    <Input
                      placeholder="No prescription to hand? Say why (for example, a repeat)"
                      value={reasons[l.productId] ?? ''}
                      onChange={(e) => setReasons({ ...reasons, [l.productId]: e.target.value })}
                    />
                  )}
                  {l.drugClass !== 'POM' && l.drugClass !== 'OTC' && (
                    <p className="text-xs text-muted-foreground">
                      A pharmacist always checks this medicine before it is sent.
                    </p>
                  )}
                </div>
              ))}
            </Section>
          )}

          <Section n={rxLines.length ? 3 : 2} title="Payment">
            {!info.data?.payment.length ? (
              <p className="text-sm text-destructive">Online payment is not set up yet. Please call the pharmacy.</p>
            ) : (
              info.data.payment.map((p) => (
                <label key={p.accountId} className="flex items-start gap-2 rounded-md border border-border p-3 text-sm">
                  <input
                    type="radio"
                    name="pay"
                    checked={accountId === p.accountId}
                    onChange={() => setAccountId(p.accountId)}
                  />
                  <span>
                    <span className="font-medium">{p.label}</span>
                    {p.instructions && <span className="block text-muted-foreground">{p.instructions}</span>}
                    {p.provider !== 'MANUAL' && (
                      <span className="block text-muted-foreground">Pay securely on the payment page.</span>
                    )}
                  </span>
                </label>
              ))
            )}
            {needsEmail && (
              <div className="space-y-1.5">
                <Label htmlFor="email">Email for the receipt</Label>
                <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
            )}
            <Input
              placeholder="Note for the pharmacy (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Section>
        </div>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Your order</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {quote.isFetching && !quote.data ? (
              <Skeleton className="h-32 w-full" />
            ) : quoteError ? (
              <p className="text-destructive">{quoteError}</p>
            ) : quote.data ? (
              <>
                {quote.data.lines.map((l) => (
                  <div key={l.productId} className="flex justify-between gap-2">
                    <span>
                      {l.packs} × {l.name}
                    </span>
                    <span className="tabular-nums">{money(l.amountKobo)}</span>
                  </div>
                ))}
                <div className="space-y-1 border-t border-border pt-2">
                  <Line label="Subtotal" value={money(quote.data.subtotalKobo)} />
                  <Line label={info.data?.taxName ?? 'Tax'} value={money(quote.data.taxKobo)} />
                  <Line
                    label="Delivery"
                    value={BigInt(quote.data.deliveryFeeKobo) ? money(quote.data.deliveryFeeKobo) : 'Free'}
                  />
                  <Line label="Total" value={money(quote.data.totalKobo)} bold />
                </div>
                <p className="text-muted-foreground">
                  {fulfilment === 'DELIVERY' ? 'Sent from ' : 'Collect at '}
                  {quote.data.location.name}
                  {quote.data.location.distanceKm != null ? ` (${quote.data.location.distanceKm} km)` : ''}
                </p>
              </>
            ) : (
              <p className="text-muted-foreground">Choose an address or a branch.</p>
            )}
            {error && <p className="text-destructive">{error}</p>}
            <Button
              className="w-full"
              disabled={placing || !quote.data || !rxReady || !accountId || (needsEmail && !email.includes('@'))}
              onClick={() => void place()}
            >
              {placing ? 'Placing…' : account && account.provider !== 'MANUAL' ? 'Pay and place order' : 'Place order'}
            </Button>
            {!rxReady && <p className="text-xs text-muted-foreground">Attach the prescriptions first.</p>}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <span className="grid size-6 place-items-center rounded-full bg-muted text-xs">{n}</span>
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
  icon,
  title,
  text,
}: {
  checked: boolean;
  onSelect: () => void;
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'flex items-start gap-3 rounded-lg border p-3 text-left',
        checked ? 'border-primary bg-primary/5' : 'border-border',
      )}
    >
      <span className="mt-0.5 [&_svg]:size-5">{icon}</span>
      <span>
        <span className="block font-medium">{title}</span>
        <span className="text-sm text-muted-foreground">{text}</span>
      </span>
    </button>
  );
}

const Line = ({ label, value, bold }: { label: string; value: string; bold?: boolean }) => (
  <div className={cn('flex justify-between', bold && 'font-semibold')}>
    <span className="text-muted-foreground">{label}</span>
    <span className="tabular-nums">{value}</span>
  </div>
);
