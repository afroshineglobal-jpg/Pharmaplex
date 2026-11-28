import { useEffect, useState } from 'react';
import type { SessionUser } from '@pharmaplex/contracts';
import { api, getToken, setToken } from './api';
import { BatchPage } from './BatchPage';
import { DashboardPage } from './DashboardPage';
import { ExpiringPage } from './ExpiringPage';
import { Layout } from './Layout';
import { LoginPage } from './LoginPage';
import { ProductPage } from './ProductPage';
import { useRoute } from './router';
import { StockPage } from './StockPage';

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

  const [section = '', id] = parts;
  let page;
  if (section === 'stock' && id) page = <ProductPage key={id} user={user} productId={id} />;
  else if (section === 'stock') page = <StockPage key={query.get('location') ?? ''} user={user} initialLocation={query.get('location')} />;
  else if (section === 'batch' && id) page = <BatchPage key={id} batchId={id} />;
  else if (section === 'expiring') page = <ExpiringPage />;
  else page = <DashboardPage />;

  return (
    <Layout user={user} section={section === 'batch' ? 'stock' : section} onSignOut={() => { setToken(null); setUser(null); }}>
      {page}
    </Layout>
  );
}
