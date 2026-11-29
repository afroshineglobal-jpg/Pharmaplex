import { useEffect, useState } from 'react';
import type { LocationDto, SessionUser, StockRowDto } from '@pharmaplex/contracts';
import { api } from './api';
import { packs } from './format';
import { go } from './router';
import { toneFor } from './categories';
import { ShelfChip } from './ui';
import { Badge, Card, ExpiryBadge, field, Loading, PageTitle, primaryBtn, secondaryBtn } from './ui';
import { AddProductForm, AddStockDialog, ImportStock } from './StockActions';
import { HoverInfo, remoteInfo } from './ProductInfo';

export function useLocations() {
  const [locations, setLocations] = useState<LocationDto[]>([]);
  useEffect(() => {
    api.locations().then(setLocations).catch(() => setLocations([]));
  }, []);
  return locations;
}

function status(row: StockRowDto, perLocation: boolean) {
  if (row.onHand === 0) return <Badge tone="red">Out of stock</Badge>;
  if (perLocation && row.reorderLevel > 0 && row.onHand < row.reorderLevel) return <Badge tone="amber">Low</Badge>;
  return <Badge tone="green">In stock</Badge>;
}

export function StockPage({ user, initialLocation }: { user: SessionUser; initialLocation: string | null }) {
  const locations = useLocations();
  const [locationId, setLocationId] = useState<string>(initialLocation ?? user.locationId ?? '');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'low' | 'out'>('all');
  const [rows, setRows] = useState<StockRowDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<'none' | 'stock' | 'product' | 'import'>('none');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const canStock = user.role === 'OWNER' || user.role === 'PHARMACIST' || user.role === 'STOREKEEPER';

  useEffect(() => {
    const t = setTimeout(() => {
      setError(null);
      api.stock(locationId || undefined, search || undefined).then(setRows).catch(() => setError('Could not load stock.'));
    }, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [locationId, search, reload]);

  const perLocation = locationId !== '';
  const isOut = (r: StockRowDto) => r.onHand === 0;
  const isLow = (r: StockRowDto) => !isOut(r) && perLocation && r.reorderLevel > 0 && r.onHand < r.reorderLevel;
  const shown = (rows ?? []).filter((r) => filter === 'all' || (filter === 'out' ? isOut(r) : isOut(r) || isLow(r)));
  const counts = { all: rows?.length ?? 0, ok: (rows ?? []).filter((r) => !isOut(r) && !isLow(r)).length, low: (rows ?? []).filter(isLow).length, out: (rows ?? []).filter(isOut).length };

  return (
    <>
      <PageTitle
        title="Stock"
        subtitle="What is on the shelves, by batch and expiry, in every location"
        actions={canStock ? (
          <>
            <button className={primaryBtn} onClick={() => setAction('stock')}>Add stock</button>
            <button className={secondaryBtn} onClick={() => setAction('product')}>Add product</button>
            <button className={secondaryBtn} onClick={() => setAction('import')}>Import spreadsheet</button>
          </>
        ) : undefined}
      />
      {notice && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{notice}</p>}
      {action === 'stock' && <AddStockDialog onClose={() => setAction('none')} onNewProduct={() => setAction('product')} />}
      {action === 'product' && <AddProductForm onCancel={() => setAction('none')} />}
      {action === 'import' && <ImportStock onCancel={() => setAction('none')} onDone={(m) => { setAction('none'); setNotice(m); setReload((n) => n + 1); }} />}
      {rows && (
        <div className="grid grid-cols-3 gap-3">
          {([
            ['all', 'In stock', counts.ok, 'from-emerald-500 to-teal-500'],
            ['low', perLocation ? 'Low' : 'Low (pick a location)', counts.low, 'from-amber-400 to-orange-500'],
            ['out', 'Out of stock', counts.out, 'from-rose-500 to-red-600'],
          ] as const).map(([key, label, n, gradient]) => (
            <button
              key={key}
              onClick={() => setFilter(filter === key ? 'all' : key)}
              className={`rounded-2xl bg-gradient-to-br ${gradient} p-4 text-left text-white shadow-sm transition hover:brightness-105 ${filter === key && key !== 'all' ? 'ring-4 ring-slate-900/20' : ''}`}
            >
              <div className="text-sm text-white/90">{label}</div>
              <div className="text-3xl font-black">{n}</div>
            </button>
          ))}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium">
          Location
          <select className={field} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">All locations</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">
          Search
          <input className={field} placeholder="Name, generic, SKU or barcode" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label className="text-sm font-medium">
          Show
          <select className={field} value={filter} onChange={(e) => setFilter(e.target.value as 'all' | 'low' | 'out')}>
            <option value="all">All products</option>
            <option value="low">Low or out of stock</option>
            <option value="out">Out of stock</option>
          </select>
        </label>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      <Card title={rows ? `${shown.length} products` : undefined}>
        {!rows ? <Loading /> : (
          <ul className="divide-y divide-slate-100">
            {shown.map((r) => (
              <li key={r.productId}>
                <HoverInfo load={() => remoteInfo(r.productId, locationId || undefined)} onPick={(id) => go(`/stock/${id}`)}>{(infoButton) => (
                <button onClick={() => go(`/stock/${r.productId}`)} className="grid w-full gap-1 px-4 py-3 text-left text-sm hover:bg-slate-50 sm:grid-cols-[1fr_auto_auto] sm:items-center sm:gap-4">
                  <div className="flex items-center gap-3">
                    <span className={`h-9 w-1.5 shrink-0 rounded-full bg-gradient-to-b ${toneFor(r.category)}`} aria-hidden />
                    <div>
                      <div className="flex items-center gap-1.5 font-medium">{r.name} {infoButton}</div>
                      <div className="text-xs text-slate-500">{r.genericName} · {r.category} · {r.sku}{r.shelfCode && <> · <ShelfChip code={r.shelfCode} /></>}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <span className="font-medium">{packs(r.onHand, r.packSize, r.unitName)}</span>
                    {status(r, perLocation)}
                  </div>
                  <div className="sm:w-48 sm:text-right"><ExpiryBadge date={r.nearestExpiry} /></div>
                </button>
                )}</HoverInfo>
              </li>
            ))}
            {shown.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">Nothing matches.</li>}
          </ul>
        )}
      </Card>
    </>
  );
}
