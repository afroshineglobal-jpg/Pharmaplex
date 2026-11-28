import { useEffect, useState } from 'react';
import type { SessionUser } from '@pharmaplex/contracts';
import { api, getToken, setToken } from './api';
import { BatchPage } from './BatchPage';
import { DashboardPage } from './DashboardPage';
import { ExpiringPage } from './ExpiringPage';
import { Layout } from './Layout';
import { LoginPage } from './LoginPage';
import { NewOrderPage } from './NewOrderPage';
import { OrderPage } from './OrderPage';
import { OrdersPage } from './OrdersPage';
import { ProductPage } from './ProductPage';
import { ReorderPage } from './ReorderPage';
import { SalePage, SalesPage } from './SalesPage';
import { useRoute } from './router';
import { StockPage } from './StockPage';
import { SuppliersPage } from './SuppliersPage';
import { TillPage } from './TillPage';

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(() => getToken() !== null);
  const { parts, query } = useRoute();

  useEffect(() => {
    if (!checking) return;
    api.me().then(setUser).catch(() => setToken(null)).finally(() => setChecking(false));
  }, [checking]);

  if (checking) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!user) return <LoginPage onSignedIn={setUser} />;

  const signOut = () => { setToken(null); setUser(null); };
  const [section = user.role === 'CASHIER' ? 'till' : '', id] = parts;
  // The till is full screen; cashiers start there.
  if (section === 'till') return <TillPage user={user} onSignOut={signOut} />;
  let page;
  if (section === 'stock' && id) page = <ProductPage key={id} user={user} productId={id} />;
  else if (section === 'stock') page = <StockPage key={query.get('location') ?? ''} user={user} initialLocation={query.get('location')} />;
  else if (section === 'batch' && id) page = <BatchPage key={id} batchId={id} />;
  else if (section === 'expiring') page = <ExpiringPage />;
  else if (section === 'orders' && id === 'new') page = <NewOrderPage user={user} />;
  else if (section === 'orders' && id) page = <OrderPage key={id} user={user} orderId={id} />;
  else if (section === 'orders') page = <OrdersPage key={query.toString()} user={user} initialStatus={query.get('status')} supplierId={query.get('supplier')} />;
  else if (section === 'sales' && id) page = <SalePage key={id} saleId={id} />;
  else if (section === 'sales') page = <SalesPage key={query.toString()} user={user} initialLocation={query.get('location')} />;
  else if (section === 'reorder') page = <ReorderPage user={user} />;
  else if (section === 'suppliers') page = <SuppliersPage user={user} />;
  else page = <DashboardPage />;

  return (
    <Layout user={user} section={section === 'batch' ? 'stock' : section} onSignOut={signOut}>
      {page}
    </Layout>
  );
}
