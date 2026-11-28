import { useEffect, useState } from 'react';
import type { ExpiringBatchDto } from '@pharmaplex/contracts';
import { api } from './api';
import { naira, packs } from './format';
import { go } from './router';
import { useLocations } from './StockPage';
import { Card, ExpiryBadge, field, Loading, PageTitle } from './ui';

export function ExpiringPage() {
  const locations = useLocations();
  const [days, setDays] = useState(90);
  const [locationId, setLocationId] = useState('');
  const [rows, setRows] = useState<ExpiringBatchDto[] | null>(null);

  useEffect(() => {
    setRows(null);
    api.expiring(days, locationId || undefined).then(setRows).catch(() => setRows([]));
  }, [days, locationId]);

  const total = (rows ?? []).reduce((s, r) => s + BigInt(r.valueKobo), 0n);
  const expired = (rows ?? []).filter((r) => r.daysLeft <= 0).length;
  const band = (lo: number, hi: number) => {
    const list = (rows ?? []).filter((r) => r.daysLeft > lo && r.daysLeft <= hi);
    return { n: list.length, value: list.reduce((t, r) => t + BigInt(r.valueKobo), 0n) };
  };
  const tiles = [
    { label: 'Already expired', ...band(-100000, 0), gradient: 'from-rose-500 to-red-600', note: 'Take off the shelves' },
    { label: 'Within 30 days', ...band(0, 30), gradient: 'from-orange-500 to-amber-500', note: 'Sell first or return' },
    { label: `31 to ${days} days`, ...band(30, days), gradient: 'from-amber-400 to-yellow-400', note: 'Watch' },
  ];
  const urgency = (d: number) => (d <= 0 ? 'border-l-red-500' : d <= 30 ? 'border-l-orange-500' : 'border-l-amber-400');

  return (
    <>
      <PageTitle title="Expiring soon" subtitle="Batches to sell first, move or return before they become a loss" />
      {rows && (
        <div className="grid gap-3 sm:grid-cols-3">
          {tiles.map((t) => (
            <div key={t.label} className={`rounded-2xl bg-gradient-to-br ${t.gradient} p-4 text-white shadow-sm`}>
              <div className="text-sm text-white/90">{t.label}</div>
              <div className="flex items-baseline gap-2"><span className="text-3xl font-black">{t.n}</span><span className="text-sm">{t.n === 1 ? 'batch' : 'batches'}</span></div>
              <div className="text-sm font-semibold">{naira(t.value)} at cost</div>
              <div className="text-xs text-white/85">{t.note}</div>
            </div>
          ))}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium">
          Within
          <select className={field} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[30, 60, 90, 180].map((d) => <option key={d} value={d}>{d} days</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">
          Location
          <select className={field} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">All locations</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-sm text-slate-500">Value at risk (cost)</div>
          <div className="text-lg font-semibold text-amber-700">{rows ? naira(total) : '…'}</div>
          {expired > 0 && <div className="text-xs text-red-700">{expired} already expired: remove from shelves</div>}
        </div>
      </div>
      <Card title={rows ? `${rows.length} batches` : undefined}>
        {!rows ? <Loading /> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => (
              <li key={`${r.batchId}-${r.locationId}`} className={`border-l-4 ${urgency(r.daysLeft)}`}>
                <button onClick={() => go(`/batch/${r.batchId}`)} className="grid w-full gap-1 px-4 py-3 text-left text-sm hover:bg-slate-50 sm:grid-cols-[1fr_9rem_auto_12rem] sm:items-center sm:gap-4">
                  <div>
                    <div className="font-medium">{r.productName}</div>
                    <div className="text-xs text-slate-500"><span className="font-mono">{r.batchNumber}</span> · {r.locationName}</div>
                  </div>
                  <span>{packs(r.quantity, r.packSize, r.unitName)}</span>
                  <span className="text-slate-600">{naira(r.valueKobo)}</span>
                  <span className="sm:text-right"><ExpiryBadge date={r.expiryDate} /></span>
                </button>
              </li>
            ))}
            {rows.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">Nothing expires in this window.</li>}
          </ul>
        )}
      </Card>
    </>
  );
}
