import { useEffect, useState } from 'react';
import type { DashboardSummary, PurchaseOrderSummaryDto } from '@pharmaplex/contracts';
import { api } from './api';
import { formatDate, naira, nairaShort } from './format';
import { Badge, Card, PageTitle, Stat, StatusBadge } from './ui';

const COMING = [
  ['Sales today', 'M3', 'from-sky-50 to-indigo-50'],
  ['Point of sale, online and offline', 'M4 and M5', 'from-violet-50 to-fuchsia-50'],
  ['Investor view', 'M6', 'from-amber-50 to-orange-50'],
] as const;

export function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [orders, setOrders] = useState<PurchaseOrderSummaryDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.dashboard().then(setSummary).catch(() => setError('Could not load the dashboard.'));
    api.orders().then((o) => setOrders(o.slice(0, 5))).catch(() => setOrders([]));
  }, []);

  return (
    <>
      <PageTitle title="Dashboard" subtitle={summary ? `${summary.tenantName} · ${summary.locations.length} locations` : undefined} />
      {error && <p className="text-sm text-red-600">{error}</p>}

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="col-span-2 lg:col-span-1">
          <Stat label="Stock value at cost" value={summary ? nairaShort(summary.stockValueKobo) : undefined} hint={summary ? naira(summary.stockValueKobo) : undefined} accent="teal" />
        </div>
        <Stat label="Products" value={summary?.productCount} accent="violet" href="#/stock" />
        <Stat label="Expiring in 90 days" value={summary?.expiringSoonCount} hint="batches" accent="amber" href="#/expiring" />
        <Stat label="Low at branches" value={summary?.lowStockCount} hint="reorder now" accent="red" href="#/reorder" />
        <Stat
          label="Orders on the way"
          value={summary?.openOrderCount}
          hint={summary ? `${nairaShort(summary.onOrderValueKobo)} to arrive` : undefined}
          accent="blue"
          href="#/orders?status=OPEN"
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-[2fr_3fr]">
        <Card title="Locations">
          <ul className="divide-y divide-slate-100">
            {summary?.locations.map((l) => (
              <li key={l.id}>
                <a href={`#/stock?location=${l.id}`} className="flex items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-teal-50/50">
                  <span className="font-medium">{l.name}</span>
                  <span className="flex items-center gap-2 text-slate-500">
                    {l.city}
                    <Badge tone={l.kind === 'WAREHOUSE' ? 'violet' : 'teal'}>{l.kind === 'WAREHOUSE' ? 'Warehouse' : 'Branch'}</Badge>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Latest purchase orders" actions={<a href="#/orders" className="text-sm font-medium text-teal-700">All orders →</a>}>
          <ul className="divide-y divide-slate-100">
            {orders?.map((o) => (
              <li key={o.id}>
                <a href={`#/orders/${o.id}`} className="grid grid-cols-[1fr_auto] items-center gap-x-3 px-4 py-3 text-sm hover:bg-sky-50/50">
                  <span className="font-medium">{o.number} · {o.supplierName}</span>
                  <StatusBadge status={o.status} />
                  <span className="text-xs text-slate-500">{o.locationName} · {formatDate(o.createdAt.slice(0, 10))}</span>
                  <span className="text-right text-xs font-medium text-slate-700">{naira(o.totalKobo)}</span>
                </a>
              </li>
            ))}
            {orders?.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">No purchase orders yet.</li>}
          </ul>
        </Card>
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        {COMING.map(([title, milestone, bg]) => (
          <div key={title} className={`rounded-xl border border-dashed border-slate-300 bg-gradient-to-br ${bg} p-4 text-sm text-slate-500`}>
            <div className="font-medium text-slate-700">{title}</div>
            <div>Coming in {milestone}</div>
          </div>
        ))}
      </section>
    </>
  );
}
