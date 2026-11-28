import { useEffect, useState } from 'react';
import type { DashboardSummary } from '@pharmaplex/contracts';
import { api } from './api';
import { naira } from './format';
import { Card } from './ui';

const COMING = [
  ['Purchase orders and goods received', 'M2'],
  ['Sales today', 'M3'],
  ['Point of sale, online and offline', 'M4 and M5'],
] as const;

export function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.dashboard().then(setSummary).catch(() => setError('Could not load the dashboard.'));
  }, []);

  return (
    <>
      <h1 className="text-xl font-semibold">Dashboard</h1>
      {error && <p className="text-sm text-red-600">{error}</p>}

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Stock value at cost" value={summary ? naira(summary.stockValueKobo) : undefined} />
        <Stat label="Products" value={summary?.productCount} />
        <Stat label="Expiring in 90 days" value={summary?.expiringSoonCount} href="#/expiring" tone="amber" />
        <Stat label="Low at branches" value={summary?.lowStockCount} href="#/stock" tone="red" />
      </section>

      <Card title="Locations">
        <ul className="divide-y divide-slate-100">
          {summary?.locations.map((l) => (
            <li key={l.id}>
              <a href={`#/stock?location=${l.id}`} className="flex items-center justify-between px-4 py-3 text-sm hover:bg-slate-50">
                <span>{l.name}</span>
                <span className="text-slate-500">{l.kind === 'WAREHOUSE' ? 'Warehouse' : 'Branch'} · {l.city}</span>
              </a>
            </li>
          ))}
        </ul>
      </Card>

      <section className="grid gap-4 sm:grid-cols-3">
        {COMING.map(([title, milestone]) => (
          <div key={title} className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">
            <div className="font-medium text-slate-700">{title}</div>
            <div>Coming in {milestone}</div>
          </div>
        ))}
      </section>
    </>
  );
}

function Stat({ label, value, href, tone }: { label: string; value: number | string | undefined; href?: string; tone?: 'amber' | 'red' }) {
  const color = tone === 'amber' ? 'text-amber-700' : tone === 'red' ? 'text-red-700' : '';
  const body = (
    <>
      <div className="text-sm text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${value ? color : ''}`}>{value ?? '…'}</div>
    </>
  );
  const cls = 'block rounded-xl border border-slate-200 bg-white p-4';
  return href ? <a href={href} className={`${cls} hover:border-teal-600`}>{body}</a> : <div className={cls}>{body}</div>;
}
