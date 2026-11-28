import { useEffect, useState } from 'react';
import type { SessionUser } from '@pharmaplex/contracts';
import { api, getToken, setToken } from './api';
import { DashboardPage } from './DashboardPage';
import { LoginPage } from './LoginPage';

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(() => getToken() !== null);

  useEffect(() => {
    if (!checking) return;
    api.me().then(setUser).catch(() => setToken(null)).finally(() => setChecking(false));
  }, [checking]);

  if (checking) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!user) return <LoginPage onSignedIn={setUser} />;
  return <DashboardPage user={user} onSignOut={() => { setToken(null); setUser(null); }} />;
}
