import { useState, type FormEvent } from 'react';
import type { SessionUser } from '@pharmaplex/contracts';
import { api, ApiError, setToken } from './api';

const DEMO_ACCOUNTS = [
  ['Owner', 'owner@demo.pharmaplex.ng'],
  ['Pharmacist', 'pharmacist@demo.pharmaplex.ng'],
  ['Storekeeper', 'store@demo.pharmaplex.ng'],
  ['Cashier, Ikeja', 'cashier@demo.pharmaplex.ng'],
  ['Cashier, Lekki', 'cashier.lekki@demo.pharmaplex.ng'],
  ['Investor (read only)', 'investor@demo.pharmaplex.ng'],
] as const;

export function LoginPage({ onSignedIn }: { onSignedIn: (user: SessionUser) => void }) {
  const [tenant, setTenant] = useState('demo-pharmacy');
  const [email, setEmail] = useState('owner@demo.pharmaplex.ng');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.login({ tenant: tenant.trim().toLowerCase(), email: email.trim(), password });
      setToken(res.accessToken);
      onSignedIn(res.user);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? 'Wrong organisation, email or password.' : 'Could not sign in. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const field = 'mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20';

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-teal-800 via-teal-600 to-emerald-500 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-xl bg-white/15 text-2xl font-black text-white ring-1 ring-white/40" aria-hidden>℞</div>
          <div className="text-3xl font-bold tracking-tight text-white">PharmaPlex</div>
          <p className="mt-1 text-sm text-teal-50">Smart pharmacy ERP for Nigeria</p>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-2xl bg-white p-6 shadow-xl">
          <label className="block text-sm font-medium">
            Organisation
            <input className={field} value={tenant} onChange={(e) => setTenant(e.target.value)} autoComplete="organization" required />
          </label>
          <label className="block text-sm font-medium">
            Email
            <input className={field} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
          </label>
          <label className="block text-sm font-medium">
            Password
            <input className={field} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </label>
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <button disabled={busy} className="w-full rounded-md bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60">
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <div className="mt-4 rounded-xl bg-white/90 p-4 text-xs text-slate-600 shadow">
          <p className="font-semibold">Demo accounts (organisation demo-pharmacy)</p>
          <ul className="mt-2 space-y-1">
            {DEMO_ACCOUNTS.map(([role, addr]) => (
              <li key={addr}>
                <button type="button" className="text-teal-700 underline" onClick={() => setEmail(addr)}>{role}</button>{' '}
                <span className="text-slate-500">{addr}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </main>
  );
}
