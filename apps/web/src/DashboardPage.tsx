import { useEffect, useState } from 'react';
import type { DashboardSummary, SessionUser } from '@pharmaplex/contracts';
import { api } from './api';

const ROLE_LABEL: Record<SessionUser['role'], string> = {
  OWNER: 'Owner', PHARMACIST: 'Pharmacist', STOREKEEPER: 'Storekeeper', CASHIER: 'Cashier',
};

const COMING = [
  ['Stock by batch and expiry', 'M1'],
  ['Purchase orders and goods received', 'M2'],
  ['Sales today and low stock', 'M3'],
  ['Point of sale, online and offline', 'M4 and M5'],
] as const;

export function DashboardPage({ user, onSignOut }: { user: SessionUser; onSignOut: () => void }) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.dashboard().then(setSummary).catch(() => setError('Could not load the dashboard.'));
  }, []);

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <span className="font-bold text-teal-700">PharmaPlex</span>
            <span className="ml-2 text-sm text-slate-500">{user.tenant.name}</span>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span>{user.fullName} · {ROLE_LABEL[user.role]}</span>
            <button onClick={onSignOut} className="rounded-md border border-slate-300 px-3 py-1 hover:bg-slate-100">Sign out</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        <h1 className="text-xl font-semibold">Dashboard</h1>
        {error && <p className="text-sm text-red-600">{error}</p>}

        <section className="grid gap-4 sm:grid-cols-3">
          <Stat label="Locations" value={summary?.locations.length} />
          <Stat label="Products in catalogue" value={summary?.productCount} />
          <Stat label="Staff accounts" value={summary?.userCount} />
        </section>

        <section className="rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-200 px-4 py-3 font-semibold">Locations</h2>
          <ul className="divide-y divide-slate-100">
            {summary?.locations.map((l) => (
              <li key={l.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <span>{l.name}</span>
                <span className="text-slate-500">{l.kind === 'WAREHOUSE' ? 'Warehouse' : 'Branch'} · {l.city}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          {COMING.map(([title, milestone]) => (
            <div key={title} className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">
              <div className="font-medium text-slate-700">{title}</div>
              <div>Coming in {milestone}</div>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-sm text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value ?? '…'}</div>
    </div>
  );
}
