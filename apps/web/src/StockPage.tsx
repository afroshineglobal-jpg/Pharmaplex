import { useEffect, useState } from 'react';
import type { LocationDto, SessionUser, StockRowDto } from '@pharmaplex/contracts';
import { api } from './api';
import { packs } from './format';
import { go } from './router';
import { Badge, Card, ExpiryBadge, field, Loading } from './ui';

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
  const [filter, setFilter] = useState<'all' | 'low'>('all');
  const [rows, setRows] = useState<StockRowDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setError(null);
      api.stock(locationId || undefined, search || undefined).then(setRows).catch(() => setError('Could not load stock.'));
    }, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [locationId, search]);

  const perLocation = locationId !== '';
  const shown = (rows ?? []).filter((r) => filter === 'all' || r.onHand === 0 || (perLocation && r.onHand < r.reorderLevel));

  return (
    <>
      <h1 className="text-xl font-semibold">Stock</h1>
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
          <select className={field} value={filter} onChange={(e) => setFilter(e.target.value as 'all' | 'low')}>
            <option value="all">All products</option>
            <option value="low">Low or out of stock</option>
          </select>
        </label>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      <Card title={rows ? `${shown.length} products` : undefined}>
        {!rows ? <Loading /> : (
          <ul className="divide-y divide-slate-100">
            {shown.map((r) => (
              <li key={r.productId}>
                <button onClick={() => go(`/stock/${r.productId}`)} className="grid w-full gap-1 px-4 py-3 text-left text-sm hover:bg-slate-50 sm:grid-cols-[1fr_auto_auto] sm:items-center sm:gap-4">
                  <div>
                    <div className="font-medium">{r.name}</div>
                    <div className="text-xs text-slate-500">{r.genericName} · {r.sku}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <span className="font-medium">{packs(r.onHand, r.packSize, r.unitName)}</span>
                    {status(r, perLocation)}
                  </div>
                  <div className="sm:w-48 sm:text-right"><ExpiryBadge date={r.nearestExpiry} /></div>
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">Nothing matches.</li>}
          </ul>
        )}
      </Card>
    </>
  );
}
