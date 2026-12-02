import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pharmaplex/ui';
import { Link } from '@tanstack/react-router';
import { Bell, Building2, FileText, LogOut, MapPin, Package } from 'lucide-react';
import { PageHeader } from '../routes/placeholder';
import { money } from './data';
import { EmptyState, PhoneSignIn } from './parts';
import { orderSteps, usePreview } from './store';

export function PreviewAccountPage() {
  const { state, dispatch } = usePreview();

  if (!state.customer) {
    return (
      <div className="grid gap-8 md:grid-cols-2">
        <div className="max-w-md space-y-6">
          <PageHeader title="Sign in or create an account" lead="Use your phone number. We send you a one-time code." />
          <PhoneSignIn />
        </div>
        <Card className="h-fit bg-muted/40">
          <CardHeader>
            <CardTitle>With an account you can</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-3 text-sm">
              <li className="flex gap-2">
                <Package className="size-4 text-primary" aria-hidden /> Track orders and reorder in one tap
              </li>
              <li className="flex gap-2">
                <FileText className="size-4 text-primary" aria-hidden /> Keep prescriptions on file for repeat medicines
              </li>
              <li className="flex gap-2">
                <Bell className="size-4 text-primary" aria-hidden /> Get refill reminders by SMS or WhatsApp
              </li>
              <li className="flex gap-2">
                <MapPin className="size-4 text-primary" aria-hidden /> Save delivery addresses
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>
    );
  }

  const orders = state.orders.filter((o) => o.kind === 'retail');
  const prescriptions = orders.filter((o) => o.prescriptionFile);
  const addresses = [...new Set(orders.flatMap((o) => (o.address ? [o.address] : [])))];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHeader title={`Hello, ${state.customer.name.split(' ')[0]}`} lead={state.customer.phone} />
        <Button variant="outline" onClick={() => dispatch({ type: 'signOut' })}>
          <LogOut /> Sign out
        </Button>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader>
            <CardTitle>My orders</CardTitle>
          </CardHeader>
          <CardContent>
            {orders.length === 0 ? (
              <EmptyState
                icon={Package}
                text="No orders yet."
                action={
                  <Button asChild>
                    <Link to="/shop">Start shopping</Link>
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-border">
                {orders.map((o) => (
                  <Link
                    key={o.id}
                    to="/track"
                    search={{ order: o.id }}
                    className="flex items-center justify-between gap-3 py-3 hover:bg-muted/50"
                  >
                    <div>
                      <p className="font-mono text-sm">{o.id}</p>
                      <p className="text-xs text-muted-foreground">
                        {o.lines.length} item{o.lines.length === 1 ? '' : 's'} ·{' '}
                        {new Date(o.placedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                      </p>
                    </div>
                    <Badge variant="secondary">{orderSteps(o)[o.step]}</Badge>
                    <span className="font-semibold tabular-nums">{money(o.total)}</span>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Prescriptions on file</CardTitle>
              <CardDescription>Used for repeat orders until they expire.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {prescriptions.length === 0 ? (
                <p className="text-muted-foreground">None yet.</p>
              ) : (
                prescriptions.map((o) => (
                  <p key={o.id} className="flex items-center gap-2">
                    <FileText className="size-4" aria-hidden /> {o.prescriptionFile}
                    <Badge variant="outline">{o.step > 0 ? 'Approved' : 'Being checked'}</Badge>
                  </p>
                ))
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Saved addresses</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {addresses.length === 0 ? (
                <p className="text-muted-foreground">Added when you place a delivery order.</p>
              ) : (
                addresses.map((a) => (
                  <p key={a} className="flex gap-2">
                    <MapPin className="size-4 shrink-0" aria-hidden /> {a}
                  </p>
                ))
              )}
            </CardContent>
          </Card>
          <Card className="bg-muted/40">
            <CardContent className="flex items-center gap-3 text-sm">
              <Building2 className="size-5 text-primary" aria-hidden />
              <span className="flex-1">Buying for a hospital, clinic or pharmacy?</span>
              <Button size="sm" variant="outline" asChild>
                <Link to="/b2b">Business account</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
