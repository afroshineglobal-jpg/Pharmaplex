import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pharmaplex/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  BadgePercent,
  Building2,
  Check,
  Clock,
  CreditCard,
  FileCheck2,
  MapPin,
  Plus,
  ShoppingCart,
  Trash2,
  Upload,
} from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { PageHeader } from '../routes/placeholder';
import { naira, ORG_TYPES, PRICE_GROUPS, type PriceGroup, PRODUCTS, wholesalePrice } from './data';
import { Field, selectClass, StaffAction, Steps } from './parts';
import { type Business, creditUsed, orderSteps, usePreview } from './store';

export function PreviewB2bPage() {
  const { state } = usePreview();
  if (!state.business) return <Apply />;
  if (state.business.status === 'pending') return <Pending business={state.business} />;
  return <Dashboard business={state.business} />;
}

const BENEFITS = [
  { icon: BadgePercent, title: 'Agreed prices', text: 'Your own price group on every product, shown as you shop.' },
  { icon: CreditCard, title: 'Order on account', text: 'Credit terms of 30 or 60 days, with one monthly statement.' },
  { icon: MapPin, title: 'Every site', text: 'Deliver to each ward, clinic or branch; one account for all.' },
  {
    icon: FileCheck2,
    title: 'Compliant supply',
    text: 'Licences verified once; prescription-only stock supplied to you.',
  },
];

const DOCUMENTS = [
  'CAC certificate of incorporation',
  'Premises or facility licence (PCN / state ministry)',
  'Superintendent pharmacist or medical director licence',
];

function Apply() {
  const { dispatch } = usePreview();
  const [orgType, setOrgType] = useState<PriceGroup>('Hospital');
  const [orgName, setOrgName] = useState('');
  const [cac, setCac] = useState('');
  const [pcn, setPcn] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [sites, setSites] = useState<string[]>(['']);
  const [docs, setDocs] = useState<Record<string, string>>({});
  const [terms, setTerms] = useState('30 days');
  const filledSites = sites.map((s) => s.trim()).filter(Boolean);
  const ready =
    orgName.trim() &&
    cac.trim() &&
    pcn.trim() &&
    contactName.trim() &&
    contactPhone.trim() &&
    filledSites.length > 0 &&
    DOCUMENTS.every((d) => docs[d]);

  const fillSample = () => {
    setOrgType('Hospital');
    setOrgName('St. Helena Specialist Hospital');
    setCac('RC 1234567');
    setPcn('PCN/PR/LA/2026/0456');
    setContactName('Dr. Tunde Bakare');
    setContactEmail('procurement@sthelena.example');
    setContactPhone('0809 555 0101');
    setSites(['Main hospital, 4 Ajose Adeogun St, Victoria Island', 'Outpatient clinic, 22 Allen Avenue, Ikeja']);
    setDocs(
      Object.fromEntries(
        DOCUMENTS.map((d, i) => [d, ['cac-certificate.pdf', 'premises-licence.pdf', 'md-licence.pdf'][i]!]),
      ),
    );
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    dispatch({
      type: 'business.apply',
      application: {
        orgName: orgName.trim(),
        orgType,
        cac: cac.trim(),
        pcn: pcn.trim(),
        contactName: contactName.trim(),
        contactEmail: contactEmail.trim(),
        contactPhone: contactPhone.trim(),
        sites: filledSites,
        documents: Object.values(docs),
        requestedTerms: terms,
        submittedAt: new Date().toISOString(),
      },
    });
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="For hospitals, clinics and pharmacies"
        lead="Order in bulk at your agreed prices, on account, with delivery to every site."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {BENEFITS.map((b) => (
          <Card key={b.title}>
            <CardHeader>
              <b.icon className="size-6 text-primary" aria-hidden />
              <CardTitle className="pt-2">{b.title}</CardTitle>
              <CardDescription>{b.text}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>

      <form onSubmit={submit} className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold">Apply for a business account</h2>
            <p className="text-sm text-muted-foreground">
              Takes about 5 minutes. Our team verifies your documents, usually within one working day.
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={fillSample}>
            Preview: fill with a sample hospital
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>1. Your organisation</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="orgType">Type</Label>
              <select
                id="orgType"
                className={selectClass}
                value={orgType}
                onChange={(e) => setOrgType(e.target.value as PriceGroup)}
              >
                {ORG_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <Field id="orgName" label="Registered name" value={orgName} onChange={(e) => setOrgName(e.target.value)} />
            <Field
              id="cac"
              label="CAC registration number"
              value={cac}
              onChange={(e) => setCac(e.target.value)}
              placeholder="RC 1234567"
            />
            <Field
              id="pcn"
              label="Premises or facility licence number"
              value={pcn}
              onChange={(e) => setPcn(e.target.value)}
              placeholder="PCN/PR/LA/2026/0000"
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>2. Contact person</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <Field id="contactName" label="Name" value={contactName} onChange={(e) => setContactName(e.target.value)} />
            <Field
              id="contactEmail"
              label="Email"
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
            />
            <Field
              id="contactPhone"
              label="Phone"
              type="tel"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>3. Delivery sites</CardTitle>
            <CardDescription>Each ward, clinic or branch you want deliveries to.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {sites.map((s, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  aria-label={`Delivery site ${i + 1}`}
                  value={s}
                  placeholder="Name and address"
                  onChange={(e) => setSites(sites.map((x, j) => (j === i ? e.target.value : x)))}
                />
                {sites.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove site"
                    onClick={() => setSites(sites.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setSites([...sites, ''])}>
              <Plus /> Add a site
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>4. Documents</CardTitle>
            <CardDescription>PDF or photo. Preview: files stay on your device.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {DOCUMENTS.map((d) => (
              <label
                key={d}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm',
                  docs[d] ? 'border-primary bg-accent' : 'border-dashed border-border hover:bg-muted',
                )}
              >
                {docs[d] ? <Check className="size-5 text-primary" /> : <Upload className="size-5 text-primary" />}
                <span className="flex-1">{d}</span>
                <span className="text-muted-foreground">{docs[d] ?? 'Choose file'}</span>
                <input
                  type="file"
                  className="sr-only"
                  accept="image/*,application/pdf"
                  onChange={(e) => {
                    const name = e.target.files?.[0]?.name;
                    if (name) setDocs({ ...docs, [d]: name });
                  }}
                />
              </label>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>5. Payment terms</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {['Pay with each order', '30 days', '60 days'].map((t) => (
              <Button key={t} type="button" variant={terms === t ? 'default' : 'outline'} onClick={() => setTerms(t)}>
                {t}
              </Button>
            ))}
          </CardContent>
        </Card>

        <Button type="submit" size="lg" disabled={!ready}>
          Submit application
        </Button>
        {!ready && <p className="text-sm text-muted-foreground">Fill in every section and add the three documents.</p>}
      </form>
    </div>
  );
}

const REVIEW_STEPS = ['Application received', 'Documents verified', 'Licence checked', 'Credit limit set'];

function Pending({ business }: { business: Business }) {
  const { dispatch } = usePreview();
  const a = business.application;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Application received"
        lead={`Thank you, ${a.contactName}. We've emailed ${a.contactEmail || 'you'} a copy and will text ${a.contactPhone} when your account is ready.`}
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="size-5 text-warning" aria-hidden /> Under review
              </CardTitle>
              <CardDescription>Usually within one working day.</CardDescription>
            </CardHeader>
            <CardContent>
              <Steps steps={[...REVIEW_STEPS, 'Account approved']} current={business.review + 1} />
            </CardContent>
          </Card>
          <StaffAction title="the pharmacy's review">
            <span className="w-full text-amber-900">
              Staff check the CAC record and licence, confirm the superintendent or medical director, then set the price
              group and credit limit.
            </span>
            {business.review < 3 && (
              <Button size="sm" variant="outline" onClick={() => dispatch({ type: 'business.reviewStep' })}>
                Mark “{REVIEW_STEPS[business.review + 1]}”
              </Button>
            )}
            <Button size="sm" onClick={() => dispatch({ type: 'business.approve' })}>
              Approve: {a.orgType} prices, {naira(5_000_000)} limit
            </Button>
          </StaffAction>
        </div>
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>{a.orgName}</CardTitle>
            <CardDescription>{a.orgType}</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[100px_1fr] gap-y-1 text-sm">
              <dt className="text-muted-foreground">CAC</dt>
              <dd>{a.cac}</dd>
              <dt className="text-muted-foreground">Licence</dt>
              <dd>{a.pcn}</dd>
              <dt className="text-muted-foreground">Terms asked</dt>
              <dd>{a.requestedTerms}</dd>
              <dt className="text-muted-foreground">Sites</dt>
              <dd>{a.sites.length}</dd>
              <dt className="text-muted-foreground">Documents</dt>
              <dd>{a.documents.length} uploaded</dd>
            </dl>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Dashboard({ business }: { business: Business }) {
  const { state, dispatch } = usePreview();
  const navigate = useNavigate();
  const a = business.application;
  const group = a.orgType;
  const used = creditUsed(state.orders);
  const available = business.creditLimit - used;
  const orders = state.orders.filter((o) => o.kind === 'b2b');
  const [qty, setQty] = useState<Record<string, number>>({});
  const picked = Object.entries(qty).filter(([, n]) => n > 0);

  const addAll = () => {
    if (!state.shopAsBusiness) dispatch({ type: 'shopAsBusiness', on: true });
    for (const [productId, n] of picked) dispatch({ type: 'cart.add', productId, qty: n });
    setQty({});
    void navigate({ to: '/cart' });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHeader title={a.orgName} lead={`Business account · ${a.contactName}`} />
        <Badge className="bg-success text-white">
          <Check /> Approved
        </Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Price group" value={group} note={`${Math.round(PRICE_GROUPS[group] * 100)}% off retail`} />
        <Stat label="Credit limit" value={naira(business.creditLimit)} note={`${business.terms} terms`} />
        <Stat
          label="Outstanding"
          value={naira(used)}
          note={`${orders.filter((o) => !o.paid).length} unpaid invoice(s)`}
        />
        <Stat
          label="Available to order"
          value={naira(available)}
          note={
            <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full bg-primary"
                style={{ width: `${Math.max(0, Math.min(100, (available / business.creditLimit) * 100))}%` }}
              />
            </span>
          }
        />
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Quick order</CardTitle>
            <CardDescription>Enter quantities in packs. Minimums apply per product.</CardDescription>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" asChild>
              <Link to="/shop">Browse the shop</Link>
            </Button>
            <Button disabled={picked.length === 0} onClick={addAll}>
              <ShoppingCart /> Add {picked.length || ''} to cart
            </Button>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead className="text-right">Retail</TableHead>
                <TableHead className="text-right">Your price</TableHead>
                <TableHead className="text-right">Case</TableHead>
                <TableHead className="text-right">Min.</TableHead>
                <TableHead className="w-28 text-right">Qty</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {PRODUCTS.map((p) => {
                const n = qty[p.id] ?? 0;
                const low = n > 0 && n < p.moq;
                return (
                  <TableRow key={p.id}>
                    <TableCell>
                      <span className="font-medium">{p.name}</span>
                      <span className="block text-xs text-muted-foreground">{p.pack}</span>
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground line-through">{naira(p.price)}</TableCell>
                    <TableCell className="text-right font-semibold">{naira(wholesalePrice(p, group))}</TableCell>
                    <TableCell className="text-right">{p.casePack}</TableCell>
                    <TableCell className="text-right">{p.moq}</TableCell>
                    <TableCell className="text-right">
                      <Input
                        type="number"
                        min={0}
                        step={1}
                        inputMode="numeric"
                        aria-label={`Quantity of ${p.name}`}
                        className={cn('ml-auto h-8 w-20 text-right', low && 'border-destructive')}
                        value={n || ''}
                        placeholder="0"
                        onChange={(e) => setQty({ ...qty, [p.id]: Math.max(0, Number(e.target.value) || 0) })}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader>
            <CardTitle>Orders and invoices</CardTitle>
            <CardDescription>Each delivered order is invoiced; payment is due within {business.terms}.</CardDescription>
          </CardHeader>
          <CardContent>
            {orders.length === 0 ? (
              <p className="text-sm text-muted-foreground">No orders yet. Use quick order above.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order</TableHead>
                    <TableHead>Site</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">Invoice</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.map((o) => {
                    const due = new Date(new Date(o.placedAt).getTime() + 30 * 86_400_000);
                    return (
                      <TableRow key={o.id}>
                        <TableCell>
                          <Link to="/track" search={{ order: o.id }} className="font-mono text-sm hover:underline">
                            {o.id}
                          </Link>
                          {o.po && <span className="block text-xs text-muted-foreground">{o.po}</span>}
                        </TableCell>
                        <TableCell className="max-w-40 truncate text-sm">{o.site}</TableCell>
                        <TableCell>
                          <Badge variant="secondary">{orderSteps(o)[o.step]}</Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{naira(o.total)}</TableCell>
                        <TableCell className="text-right">
                          {o.paid ? (
                            <Badge variant="outline" className="text-success">
                              Paid
                            </Badge>
                          ) : (
                            <div className="flex flex-col items-end gap-1">
                              <span className="text-xs text-muted-foreground">
                                Due {due.toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}
                              </span>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7"
                                onClick={() => dispatch({ type: 'order.pay', id: o.id })}
                              >
                                Pay
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Delivery sites</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {a.sites.map((s) => (
                <p key={s} className="flex gap-2">
                  <MapPin className="size-4 shrink-0 text-primary" aria-hidden /> {s}
                </p>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Account</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[90px_1fr] gap-y-1 text-sm">
                <dt className="text-muted-foreground">Type</dt>
                <dd className="flex items-center gap-1">
                  <Building2 className="size-4" aria-hidden /> {a.orgType}
                </dd>
                <dt className="text-muted-foreground">CAC</dt>
                <dd>{a.cac}</dd>
                <dt className="text-muted-foreground">Licence</dt>
                <dd>{a.pcn}</dd>
                <dt className="text-muted-foreground">Contact</dt>
                <dd>{a.contactPhone}</dd>
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: ReactNode }) {
  return (
    <Card className="gap-1 py-4">
      <CardContent className="space-y-1 px-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-2xl font-bold tabular-nums">{value}</p>
        <div className="text-xs text-muted-foreground">{note}</div>
      </CardContent>
    </Card>
  );
}
