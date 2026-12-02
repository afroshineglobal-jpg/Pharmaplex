import { useEffect, useState } from 'react';
import type { SessionUser } from '@pharmaplex/contracts';
import { api, getToken, NetworkError, setToken } from './api';
import { cachedUser, rememberUser } from './offline/session';
import { BatchPage } from './BatchPage';
import { CustomerPage, CustomersPage } from './CustomersPage';
import { DiscountCodesPage } from './DiscountCodesPage';
import { DashboardPage } from './DashboardPage';
import { ExpiringPage } from './ExpiringPage';
import { Layout } from './Layout';
import { InvestorPage } from './InvestorPage';
import { LoginPage } from './LoginPage';
import { NewOrderPage } from './NewOrderPage';
import { OrderPage } from './OrderPage';
import { OrdersPage } from './OrdersPage';
import { ProductPage } from './ProductPage';
import { ReorderPage } from './ReorderPage';
import { SalePage, SalesPage } from './SalesPage';
import { ShelfPage, ShelvesPage } from './ShelvesPage';
import { useRoute } from './router';
import { setCompany } from './format';
import { StockPage } from './StockPage';
import { SupplierCataloguePage } from './SupplierCataloguePage';
import { SuppliersPage } from './SuppliersPage';
import { TillPage } from './TillPage';
import { WelcomePage } from './WelcomePage';
import { permissionsOf } from './layout/nav';

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(() => getToken() !== null);
  const { parts, query } = useRoute();

  useEffect(() => {
    if (!checking) return;
    api.me()
      .then(setUser)
      .catch((e) => {
        // No connection: carry on as the person who signed in on this tab, so the till still opens.
        const saved = e instanceof NetworkError ? cachedUser() : null;
        if (saved) setUser(saved);
        else setToken(null);
      })
      .finally(() => setChecking(false));
  }, [checking]);
  useEffect(() => { if (user) rememberUser(user); }, [user]);

  if (checking) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!user) return <LoginPage onSignedIn={setUser} />;

  setCompany(user.tenant);
  const signOut = () => { setToken(null); rememberUser(null); setUser(null); };
  const [section = user.role === 'CASHIER' ? 'till' : user.role === 'INVESTOR' ? 'investor' : '', id] = parts;
  // The till is full screen; cashiers start there.
  if (section === 'till') return <TillPage user={user} onSignOut={signOut} />;
  let page;
  if (section === 'stock' && id) page = <ProductPage key={id} user={user} productId={id} openReceive={query.get('receive') === '1'} />;
  else if (section === 'stock') page = <StockPage key={query.get('location') ?? ''} user={user} initialLocation={query.get('location')} />;
  else if (section === 'batch' && id) page = <BatchPage key={id} batchId={id} />;
  else if (section === 'expiring') page = <ExpiringPage />;
  else if (section === 'orders' && id === 'new') page = <NewOrderPage user={user} />;
  else if (section === 'orders' && id) page = <OrderPage key={id} user={user} orderId={id} />;
  else if (section === 'orders') page = <OrdersPage key={query.toString()} user={user} initialStatus={query.get('status')} supplierId={query.get('supplier')} />;
  else if (section === 'sales' && id) page = <SalePage key={id} saleId={id} />;
  else if (section === 'sales') page = <SalesPage key={query.toString()} user={user} initialLocation={query.get('location')} />;
  else if (section === 'reorder') page = <ReorderPage user={user} />;
  else if (section === 'suppliers' && id) page = <SupplierCataloguePage key={id} user={user} supplierId={id} />;
  else if (section === 'suppliers') page = <SuppliersPage user={user} />;
  else if (section === 'investor') page = <InvestorPage />;
  else if (section === 'customers' && id) page = <CustomerPage key={id} user={user} customerId={id} />;
  else if (section === 'customers') page = <CustomersPage user={user} />;
  else if (section === 'codes') page = <DiscountCodesPage user={user} />;
  else if (section === 'shelves' && id) page = <ShelfPage key={id} shelfId={id} />;
  else if (section === 'shelves') page = <ShelvesPage key={query.get('location') ?? ''} user={user} initialLocation={query.get('location')} />;
  else if (permissionsOf(user).includes('dashboard.view')) page = <DashboardPage />;
  else page = <WelcomePage user={user} />;

  return (
    <Layout user={user} section={section === 'batch' ? 'stock' : section} onSignOut={signOut}>
      {page}
    </Layout>
  );
}
