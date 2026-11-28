import { useCallback, useEffect, useRef, useState } from 'react';
import type { DashboardSummary, LiveEvent, PurchaseOrderSummaryDto, SalesReportDto } from '@pharmaplex/contracts';
import { api, useLiveEvents } from './api';
import { DailySalesChart, PaymentMix, SERIES, TopProducts } from './charts';
import { formatDate, naira, nairaShort } from './format';
import { Badge, Card, PageTitle, Stat, StatusBadge } from './ui';

const RANGES = [7, 30, 90] as const;

const COMING = [
  ['Point of sale, online and offline', 'M4 and M5', 'from-violet-50 to-fuchsia-50'],
  ['Investor view', 'M6', 'from-amber-50 to-orange-50'],
] as const;

function Delta({ now, before, label }: { now: bigint; before: bigint; label: string }) {
  if (before === 0n) return null;
  const pct = Number(((now - before) * 1000n) / before) / 10;
  const up = pct >= 0;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${up ? 'text-emerald-700' : 'text-rose-700'}`}>
      <span aria-hidden>{up ? '▲' : '▼'}</span>{Math.abs(pct).toFixed(1)}% {label}
    </span>
  );
}

export function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [report, setReport] = useState<SalesReportDto | null>(null);
  const [orders, setOrders] = useState<PurchaseOrderSummaryDto[] | null>(null);
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const refresh = useRef<ReturnType<typeof setTimeout>>(undefined);

  const loadSummary = useCallback(() => api.dashboard().then(setSummary).catch(() => setError('Could not load the dashboard.')), []);
  const loadReport = useCallback(() => api.salesReport(days).then(setReport).catch(() => undefined), [days]);
  useEffect(() => { loadSummary(); api.orders().then((o) => setOrders(o.slice(0, 5))).catch(() => setOrders([])); }, [loadSummary]);
  useEffect(() => { loadReport(); }, [loadReport]);

  const live = useLiveEvents((e: LiveEvent) => {
    if (e.type === 'sale.created') {
      const where = summary?.todayByLocation.find((l) => l.locationId === e.locationId)?.name;
      setFlash(where ? `New sale at ${where}` : 'New sale');
      setTimeout(() => setFlash(null), 4000);
    }
    clearTimeout(refresh.current);
    refresh.current = setTimeout(() => {
      loadSummary();
      if (e.type === 'sale.created') loadReport();
      if (e.type === 'order.changed' || e.type === 'stock.changed') api.orders().then((o) => setOrders(o.slice(0, 5))).catch(() => undefined);
    }, 600);
  });

  const t = report?.totals;
  const margin = t && BigInt(t.salesKobo) > 0n ? Number(((BigInt(t.salesKobo) - BigInt(t.costKobo)) * 1000n) / BigInt(t.salesKobo)) / 10 : null;
  const branchColor = (id: string) => SERIES[Math.max(report?.locations.findIndex((l) => l.id === id) ?? 0, 0) % SERIES.length];

  return (
    <>
      <PageTitle
        title="Dashboard"
        subtitle={summary ? `${summary.tenantName} · ${summary.locations.length} locations` : undefined}
        actions={
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ring-1 ${live ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-100 text-slate-500 ring-slate-200'}`}>
            <span className={`h-2 w-2 rounded-full ${live ? 'animate-pulse bg-emerald-500' : 'bg-slate-400'}`} aria-hidden />
            {live ? 'Live' : 'Connecting…'}
          </span>
        }
      />
      {error && <p className="text-sm text-red-600">{error}</p>}
      {flash && (
        <div className="fixed bottom-4 right-4 z-20 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white shadow-lg" role="status">{flash}</div>
      )}

      {/* Today */}
      <section className="grid gap-4 lg:grid-cols-[1.3fr_1fr_1fr]">
        <div className="rounded-2xl bg-gradient-to-br from-teal-700 via-teal-600 to-emerald-500 p-5 text-white shadow-md">
          <div className="text-sm text-teal-50">Sales today</div>
          <div className="mt-1 text-5xl font-bold tracking-tight">{summary ? nairaShort(summary.todaySalesKobo) : '…'}</div>
          <div className="mt-1 text-sm text-teal-50">{summary ? `${summary.todaySalesCount} sales · ${naira(summary.todaySalesKobo)}` : ''}</div>
        </div>
        {summary?.todayByLocation.map((l) => (
          <a key={l.locationId} href={`#/sales?location=${l.locationId}`} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:shadow-md">
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: branchColor(l.locationId) }} aria-hidden />{l.name} today
            </div>
            <div className="mt-1 text-3xl font-bold tracking-tight text-slate-900">{nairaShort(l.salesKobo)}</div>
            <div className="text-xs text-slate-500">{l.count} sales</div>
          </a>
        ))}
      </section>

      {/* Period */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">Sales over time</h2>
        <div className="flex gap-1 rounded-full bg-white p-1 shadow-sm ring-1 ring-slate-200">
          {RANGES.map((r) => (
            <button key={r} onClick={() => setDays(r)} className={`rounded-full px-3 py-1 text-sm ${days === r ? 'bg-teal-700 font-semibold text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
              {r} days
            </button>
          ))}
        </div>
      </div>

      <section className={`grid grid-cols-2 gap-4 lg:grid-cols-4 ${report ? '' : 'opacity-60'}`}>
        <Stat label={`Sales, last ${days} days`} value={t ? nairaShort(t.salesKobo) : undefined} hint={undefined} accent="teal" />
        <Stat label="Gross margin" value={margin !== null ? `${margin.toFixed(1)}%` : undefined} hint={t ? `${nairaShort(BigInt(t.salesKobo) - BigInt(t.costKobo))} profit before costs` : undefined} accent="violet" />
        <Stat label="Average sale" value={t ? naira(t.averageBasketKobo) : undefined} accent="blue" />
        <Stat label="Number of sales" value={t?.count.toLocaleString('en-NG')} accent="amber" href="#/sales" />
      </section>
      {report && t && (
        <p className="-mt-3 text-sm text-slate-600">
          <Delta now={BigInt(t.salesKobo)} before={BigInt(report.previous.salesKobo)} label={`against the ${days} days before`} />
        </p>
      )}

      <Card title="Sales per day by branch">
        <div className={`p-4 ${report ? '' : 'opacity-60'}`}>{report ? <DailySalesChart report={report} /> : <div className="h-56" />}</div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`Best sellers, last ${days} days`}>
          <div className="p-4">{report && <TopProducts items={report.topProducts} />}</div>
        </Card>
        <Card title="How customers paid">
          <div className="p-4">{report && <PaymentMix mix={report.paymentMix} />}</div>
          {report && (
            <div className="border-t border-slate-100 p-4">
              <div className="mb-2 text-sm font-medium text-slate-700">By branch</div>
              <ul className="space-y-1 text-sm">
                {report.byLocation.map((b) => (
                  <li key={b.locationId} className="flex justify-between">
                    <span className="flex items-center gap-2 text-slate-600"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: branchColor(b.locationId) }} aria-hidden />{b.name}</span>
                    <span className="font-medium text-slate-800">{naira(b.salesKobo)} · {b.count} sales</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>

      {/* Stock and buying */}
      <h2 className="text-lg font-semibold text-slate-900">Stock and buying</h2>
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="col-span-2 lg:col-span-1">
          <Stat label="Stock value at cost" value={summary ? nairaShort(summary.stockValueKobo) : undefined} hint={summary ? naira(summary.stockValueKobo) : undefined} accent="teal" />
        </div>
        <Stat label="Products" value={summary?.productCount} accent="violet" href="#/stock" />
        <Stat label="Expiring in 90 days" value={summary?.expiringSoonCount} hint="batches" accent="amber" href="#/expiring" />
        <Stat label="Low at branches" value={summary?.lowStockCount} hint="reorder now" accent="red" href="#/reorder" />
        <Stat label="Orders on the way" value={summary?.openOrderCount} hint={summary ? `${nairaShort(summary.onOrderValueKobo)} to arrive` : undefined} accent="blue" href="#/orders?status=OPEN" />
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

      <section className="grid gap-4 sm:grid-cols-2">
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
