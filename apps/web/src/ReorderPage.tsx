import { useEffect, useState } from 'react';
import type { PurchaseOrderSummaryDto, ReorderSuggestionDto, SessionUser } from '@pharmaplex/contracts';
import { api, ApiError } from './api';
import { naira, packs } from './format';
import { useLocations } from './StockPage';
import { Badge, Card, ErrorText, field, Loading, PageTitle, primaryBtn } from './ui';

export function ReorderPage({ user }: { user: SessionUser }) {
  const locations = useLocations();
  const [locationId, setLocationId] = useState(user.locationId ?? '');
  const [rows, setRows] = useState<ReorderSuggestionDto[] | null>(null);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [created, setCreated] = useState<PurchaseOrderSummaryDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!locationId && locations.length) setLocationId(locations.find((l) => l.name.startsWith('Ikeja'))?.id ?? locations[0]!.id);
  }, [locations, locationId]);

  const load = (id: string) => {
    setRows(null);
    api.suggestions(id).then((r) => {
      setRows(r);
      setChosen(Object.fromEntries(r.filter((x) => x.supplierId).map((x) => [x.productId, String(x.suggestedPacks)])));
    }).catch(() => setError('Could not load suggestions.'));
  };
  useEffect(() => {
    if (locationId) load(locationId);
  }, [locationId]);

  const canBuy = user.role !== 'CASHIER' && (user.role === 'OWNER' || user.locationId === locationId);
  const picked = (rows ?? []).filter((r) => chosen[r.productId] !== undefined && Number(chosen[r.productId]) > 0);
  const total = picked.reduce((t, r) => t + BigInt(r.packCostKobo) * BigInt(Number(chosen[r.productId])), 0n);
  const suppliersPicked = new Set(picked.map((r) => r.supplierId)).size;
  const allowed = user.role === 'OWNER' ? locations : locations.filter((l) => l.id === user.locationId);

  async function createOrders() {
    setBusy(true);
    setError(null);
    try {
      const orders = await api.ordersFromSuggestions({
        locationId, items: picked.map((r) => ({ productId: r.productId, packs: Number(chosen[r.productId]) })),
      });
      setCreated(orders);
      load(locationId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the orders.');
    } finally {
      setBusy(false);
    }
  }

  const toggle = (r: ReorderSuggestionDto) => setChosen((c) => {
    const copy = { ...c };
    if (copy[r.productId] !== undefined) delete copy[r.productId];
    else copy[r.productId] = String(r.suggestedPacks);
    return copy;
  });

  return (
    <>
      <PageTitle title="Reorder suggestions" subtitle="Products under their reorder level, topped up to three times that level, less anything already on order." />
      <label className="block text-sm font-medium sm:w-72">Location
        <select className={field} value={locationId} onChange={(e) => { setLocationId(e.target.value); setCreated(null); }}>
          {allowed.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </label>

      {created && created.length > 0 && (
        <div className="rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 p-4 text-sm text-white shadow-sm" role="status">
          <div className="font-semibold">Created {created.length} draft {created.length === 1 ? 'order' : 'orders'}</div>
          <ul className="mt-1 space-y-0.5">
            {created.map((o) => (
              <li key={o.id}><a href={`#/orders/${o.id}`} className="underline">{o.number}</a> · {o.supplierName} · {naira(o.totalKobo)}</li>
            ))}
          </ul>
        </div>
      )}

      <Card
        title={rows ? `${rows.length} products to reorder` : undefined}
        actions={canBuy && rows && rows.length > 0 && (
          <button className={primaryBtn} disabled={busy || picked.length === 0} onClick={createOrders}>
            {busy ? 'Creating…' : `Create ${suppliersPicked || ''} draft ${suppliersPicked === 1 ? 'order' : 'orders'} · ${naira(total)}`}
          </button>
        )}
      >
        {!rows ? <Loading /> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => {
              const on = chosen[r.productId] !== undefined;
              return (
                <li key={r.productId} className={`grid grid-cols-[auto_1fr_5rem] items-center gap-3 px-4 py-3 text-sm sm:grid-cols-[auto_1fr_12rem_5rem_7rem] ${on ? 'bg-teal-50/40' : ''}`}>
                  <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={on} disabled={!r.supplierId || !canBuy} onChange={() => toggle(r)} aria-label={`Order ${r.name}`} />
                  <div>
                    <a href={`#/stock/${r.productId}`} className="font-medium hover:text-teal-700">{r.name}</a>
                    <div className="text-xs text-slate-500">
                      {r.supplierName ?? <span className="text-red-600">No usual supplier</span>} · {r.category}
                    </div>
                  </div>
                  <div className="hidden text-xs sm:block">
                    <div><Badge tone={r.onHand === 0 ? 'red' : 'amber'}>{r.onHand === 0 ? 'Out of stock' : `${packs(r.onHand, r.packSize, r.unitName)} left`}</Badge></div>
                    <div className="mt-1 text-slate-500">
                      Level {packs(r.reorderLevel, r.packSize, r.unitName)}{r.onOrder > 0 ? ` · ${packs(r.onOrder, r.packSize, r.unitName)} on order` : ''}
                    </div>
                  </div>
                  <input
                    aria-label={`Packs of ${r.name}`} className={`${field} mt-0`} type="number" min={1} disabled={!on}
                    value={chosen[r.productId] ?? r.suggestedPacks}
                    onChange={(e) => setChosen({ ...chosen, [r.productId]: e.target.value })}
                  />
                  <div className="hidden text-right font-medium sm:block">{naira(BigInt(r.packCostKobo) * BigInt(Number(chosen[r.productId] ?? r.suggestedPacks) || 0))}</div>
                </li>
              );
            })}
            {rows.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">Nothing to reorder here. Everything is above its reorder level or already on order.</li>}
          </ul>
        )}
      </Card>
      <ErrorText error={error} />
    </>
  );
}
