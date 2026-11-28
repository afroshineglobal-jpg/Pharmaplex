import { useEffect, useState } from 'react';
import type { InvestorOverviewDto } from '@pharmaplex/contracts';
import { api } from './api';
import { DailySalesChart } from './charts';
import { formatDateTime, naira, nairaShort } from './format';
import { Card, Loading } from './ui';

const GOOD = '#00b894', WARN = '#f5a524', BAD = '#e5484d', BAR = '#257de0';

function Delta({ pct, light }: { pct: number | null; light?: boolean }) {
  if (pct === null) return null;
  const up = pct >= 0;
  const tone = light ? (up ? 'bg-white/20 text-white' : 'bg-rose-500/80 text-white') : up ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700';
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>
      {up ? '▲' : '▼'} {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

function HeroTile({ label, value, hint, delta, gradient }: { label: string; value: string; hint: string; delta?: number | null; gradient: string }) {
  return (
    <div className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${gradient} p-5 text-white shadow-lg`}>
      <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-white/10" aria-hidden />
      <div className="text-sm font-medium text-white/85">{label}</div>
      <div className="mt-1 flex flex-wrap items-baseline gap-2">
        <span className="text-3xl font-black tracking-tight">{value}</span>
        {delta !== undefined && <Delta pct={delta} light />}
      </div>
      <div className="mt-1 text-xs text-white/80">{hint}</div>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-slate-200">
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="text-xl font-bold text-slate-900">{value}</div>
    </div>
  );
}

const LIVE = [
  ['Stock by batch and expiry', 'Every movement in an append-only ledger; earliest expiry sold first'],
  ['Purchasing', 'Reorder suggestions, purchase orders and goods received by batch'],
  ['Till', 'Barcode scanning, packs or loose tablets, cash, transfer and card, shift cash-up'],
  ['Offline selling', 'The till keeps selling without internet and sends sales when it reconnects'],
  ['Live head office view', 'Sales from every branch appear on the dashboard as they happen'],
] as const;
const NEXT = ['Distributors and importers selling to pharmacies on the platform', 'NAFDAC and regulatory reports', 'Mobile app for owners'];

export function InvestorPage() {
  const [o, setO] = useState<InvestorOverviewDto | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api.investorOverview().then(setO).catch((e) => setError(e.message)); }, []);
  if (error) return <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>;
  if (!o) return <Loading />;
  const h = o.headline;
  const s = o.stock;
  const stockCost = Number(s.valueAtCostKobo);
  const healthy = Math.max(stockCost - Number(s.atRiskKobo) - Number(s.expiredKobo), 0);
  const stockParts = [
    { label: 'Healthy', value: healthy, color: GOOD },
    { label: 'Expires within 90 days', value: Number(s.atRiskKobo), color: WARN },
    { label: 'Expired', value: Number(s.expiredKobo), color: BAD },
  ];
  const catMax = Math.max(...o.categories.map((c) => Number(c.salesKobo)), 1);
  const catTotal = o.categories.reduce((t, c) => t + Number(c.salesKobo), 0);
  const branchMax = Math.max(...o.branches.map((b) => Number(b.revenue30Kobo)), 1);

  return (
    <>
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-700 via-violet-700 to-fuchsia-600 px-6 py-7 text-white shadow-xl">
        <div className="absolute -right-16 -top-20 h-64 w-64 rounded-full bg-white/10" aria-hidden />
        <div className="absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-fuchsia-400/20" aria-hidden />
        <p className="text-sm font-medium text-violet-100">Investor overview · {o.tenantName}</p>
        <h1 className="mt-1 max-w-2xl text-3xl font-black leading-tight sm:text-4xl">
          {nairaShort(h.annualRunRateKobo)} a year in sales across {h.branches} branches, growing {h.growthPct !== null ? `${h.growthPct >= 0 ? '+' : ''}${h.growthPct.toFixed(1)}%` : ''} month on month
        </h1>
        <p className="mt-2 text-sm text-violet-100">Figures from the live system, as of {formatDateTime(o.asOf)}. Read-only view.</p>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <HeroTile label="Sales, last 30 days" value={nairaShort(h.revenue30Kobo)} delta={h.growthPct} hint={`vs ${nairaShort(h.revenuePrev30Kobo)} the 30 days before`} gradient="from-sky-500 to-indigo-600" />
        <HeroTile label="Annual run rate" value={nairaShort(h.annualRunRateKobo)} hint="Last 30 days × 12" gradient="from-violet-500 to-fuchsia-600" />
        <HeroTile label="Gross margin" value={`${h.grossMarginPct.toFixed(1)}%`} hint="Sales before VAT less cost of goods, 90 days" gradient="from-emerald-500 to-teal-600" />
        <HeroTile label="Average basket" value={naira(h.averageBasketKobo)} hint={`${h.transactions30.toLocaleString('en-NG')} sales in 30 days`} gradient="from-orange-500 to-rose-500" />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Mini label="Customers served, 90 days" value={h.customersServed90.toLocaleString('en-NG')} />
        <Mini label="Products sold" value={h.activeProducts.toLocaleString('en-NG')} />
        <Mini label="Stock turns a year" value={s.turnsPerYear !== null ? `${s.turnsPerYear}×` : '—'} />
        <Mini label="Sales made offline" value={h.offlineSales.toLocaleString('en-NG')} />
      </div>

      <Card title="Weekly sales by branch, last 13 weeks">
        <div className="p-4"><DailySalesChart period="week" report={{ locations: o.locations, days: o.weeks.map((w) => ({ date: w.end, salesKobo: w.salesKobo, count: 0 })) }} /></div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Branches, last 30 days">
          <ul className="divide-y divide-slate-100">
            {o.branches.map((b) => (
              <li key={b.locationId} className="px-4 py-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold">{b.name}</span>
                  <span className="flex items-center gap-2"><span className="text-lg font-bold">{nairaShort(b.revenue30Kobo)}</span><Delta pct={b.growthPct} /></span>
                </div>
                <div className="mt-2 h-2.5 rounded-r" style={{ width: `${(Number(b.revenue30Kobo) / branchMax) * 100}%`, background: BAR }} aria-hidden />
                <dl className="mt-2 grid grid-cols-3 gap-2 text-xs text-slate-500">
                  <div><dt>Margin</dt><dd className="text-sm font-semibold text-slate-800">{b.grossMarginPct.toFixed(1)}%</dd></div>
                  <div><dt>Average basket</dt><dd className="text-sm font-semibold text-slate-800">{naira(b.averageBasketKobo)}</dd></div>
                  <div><dt>Stock at cost</dt><dd className="text-sm font-semibold text-slate-800">{nairaShort(b.stockValueKobo)}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Sales by category, 90 days">
          <ul className="space-y-3 p-4">
            {o.categories.map((c) => (
              <li key={c.category} className="text-sm" title={`${c.category}: ${naira(c.salesKobo)}, margin ${c.grossMarginPct.toFixed(1)}%`}>
                <div className="mb-1 flex justify-between gap-2">
                  <span className="text-slate-700">{c.category}</span>
                  <span className="text-xs text-slate-500">{catTotal ? Math.round((Number(c.salesKobo) / catTotal) * 100) : 0}% of sales · margin {c.grossMarginPct.toFixed(1)}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-3.5 rounded-r" style={{ width: `${Math.max((Number(c.salesKobo) / catMax) * 78, 1)}%`, background: BAR }} />
                  <span className="whitespace-nowrap text-xs font-medium text-slate-700">{nairaShort(c.salesKobo)}</span>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Stock health">
        <div className="grid gap-6 p-4 lg:grid-cols-[2fr_1fr]">
          <div>
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-slate-500">Stock on the shelves, at cost</span>
              <span className="text-xl font-bold">{naira(s.valueAtCostKobo)}</span>
            </div>
            <div className="mt-3 flex h-8 gap-0.5" role="img" aria-label={stockParts.map((p) => `${p.label} ${stockCost ? Math.round((p.value / stockCost) * 100) : 0}%`).join(', ')}>
              {stockParts.filter((p) => p.value > 0).map((p) => (
                <div key={p.label} className="flex items-center rounded px-2 text-xs font-semibold text-slate-900" style={{ width: `${(p.value / stockCost) * 100}%`, background: p.color }} title={`${p.label}: ${naira(String(p.value))}`}>
                  {p.value / stockCost >= 0.1 ? `${Math.round((p.value / stockCost) * 100)}%` : ''}
                </div>
              ))}
            </div>
            <ul className="mt-3 space-y-1 text-sm">
              {stockParts.map((p) => (
                <li key={p.label} className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-slate-600"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />{p.label}</span>
                  <span className="font-medium text-slate-800">{naira(String(p.value))}</span>
                </li>
              ))}
            </ul>
          </div>
          <dl className="grid content-start gap-3">
            <div className="rounded-xl bg-emerald-50 px-4 py-3 ring-1 ring-emerald-200"><dt className="text-xs text-emerald-800">Value at selling price</dt><dd className="text-lg font-bold text-emerald-900">{nairaShort(s.valueAtRetailKobo)}</dd></div>
            <div className="rounded-xl bg-sky-50 px-4 py-3 ring-1 ring-sky-200"><dt className="text-xs text-sky-800">Days of stock at today's pace</dt><dd className="text-lg font-bold text-sky-900">{s.coverDays ?? '—'} days</dd></div>
          </dl>
        </div>
      </Card>

      <Card title="The platform">
        <div className="grid gap-6 p-4 md:grid-cols-[3fr_2fr]">
          <ul className="space-y-3">
            {LIVE.map(([name, what]) => (
              <li key={name} className="flex gap-3">
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-500 text-xs font-bold text-white" aria-hidden>✓</span>
                <span><span className="font-semibold">{name}</span> <span className="text-slate-500">· {what}</span></span>
              </li>
            ))}
          </ul>
          <div className="rounded-2xl bg-gradient-to-br from-amber-50 to-orange-50 p-4 ring-1 ring-amber-200">
            <p className="text-sm font-semibold text-amber-900">Coming next</p>
            <ul className="mt-2 space-y-1.5 text-sm text-amber-900">
              {NEXT.map((n) => <li key={n}>→ {n}</li>)}
            </ul>
          </div>
        </div>
      </Card>
    </>
  );
}
