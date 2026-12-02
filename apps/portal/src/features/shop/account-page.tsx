import type { AddressDto } from '@pharmaplex/contracts';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@pharmaplex/ui';
import { useQuery } from '@tanstack/react-query';
import { LogOut, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '../../routes/placeholder';
import { AddressForm } from './address-form';
import { saveSession, shopApi, shopPath, useShopSession } from './shop-api';
import { SignIn } from './sign-in';
import { OrderList } from './track-page';

/** /account: the shopper's orders, addresses and sign-out. */
export function AccountPage() {
  const session = useShopSession();
  const [adding, setAdding] = useState(false);
  const addresses = useQuery({
    queryKey: ['shop-addresses', session?.customer.id],
    enabled: !!session,
    queryFn: async () => (await shopApi.get<AddressDto[]>(shopPath('/addresses'))).data,
  });
  if (!session) {
    return (
      <div className="space-y-6">
        <PageHeader title="Your account" lead="Sign in to see your orders and addresses." />
        <SignIn />
      </div>
    );
  }
  const c = session.customer;
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHeader title={`Hello, ${c.firstName}`} lead={`${c.phone}${c.email ? ` · ${c.email}` : ''}`} />
        <Button variant="outline" onClick={() => saveSession(null)}>
          <LogOut /> Sign out
        </Button>
      </div>
      <OrderList />
      <Card>
        <CardHeader>
          <CardTitle>Delivery addresses</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {addresses.data?.map((a) => (
            <div
              key={a.id}
              className="flex items-center justify-between gap-2 rounded-md border border-border p-3 text-sm"
            >
              <span>{[a.line1, a.area, a.state].filter(Boolean).join(', ')}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Remove address"
                onClick={async () => {
                  await shopApi.delete(shopPath(`/addresses/${a.id}`));
                  void addresses.refetch();
                }}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          {adding ? (
            <AddressForm
              onSaved={() => {
                setAdding(false);
                void addresses.refetch();
              }}
              onCancel={() => setAdding(false)}
            />
          ) : (
            <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
              Add an address
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
