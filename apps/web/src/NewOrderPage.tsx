import { useEffect, useState } from 'react';
import type { SessionUser, StockRowDto, SupplierDto } from '@pharmaplex/contracts';
import { api, ApiError } from './api';
import { naira, packOf } from './format';
import { go } from './router';
import { useLocations } from './StockPage';
import { Card, ErrorText, field, PageTitle, primaryBtn, secondaryBtn } from './ui';

interface Line {
  product: StockRowDto;
  packs: string;
}

export function NewOrderPage({ user }: { user: SessionUser }) {
  const locations = useLocations();
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [locationId, setLocationId] = useState(user.locationId ?? '');
  const [expectedDate, setExpectedDate] = useState('');
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<StockRowDto[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.suppliers().then(setSuppliers).catch(() => setSuppliers([]));
  }, []);
  useEffect(() => {
    if (!locationId && locations.length) setLocationId(locations.find((l) => l.kind === 'WAREHOUSE')?.id ?? locations[0]!.id);
  }, [locations, locationId]);
  useEffect(() => {
    if (search.trim().length < 2) return setResults([]);
    const t = setTimeout(() => api.stock(locationId || undefined, search).then((r) => setResults(r.slice(0, 8))).catch(() => setResults([])), 250);
    return () => clearTimeout(t);
  }, [search, locationId]);

  const allowed = user.role === 'OWNER' ? locations : locations.filter((l) => l.id === user.locationId);
  const total = lines.reduce((t, l) => t + BigInt(l.product.packCostKobo) * BigInt(Number(l.packs) || 0), 0n);

  const add = (p: StockRowDto) => {
    if (!lines.some((l) => l.product.productId === p.productId)) setLines([...lines, { product: p, packs: '1' }]);
    setSearch('');
    setResults([]);
  };

  async function save() {
    setError(null);
    if (!supplierId) return setError('Choose a supplier.');
    if (!lines.length) return setError('Add at least one product.');
    setBusy(true);
    try {
      const order = await api.createOrder({
        supplierId, locationId, expectedDate: expectedDate || undefined, note: note || undefined,
        lines: lines.map((l) => ({ productId: l.product.productId, packs: Math.max(1, Number(l.packs) || 1) })),
      });
      go(`/orders/${order.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the order.');
      setBusy(false);
    }
  }

  return (
    <>
      <div><a href="#/orders" className="text-sm text-teal-700">← Purchase orders</a></div>
      <PageTitle title="New purchase order" subtitle="Saved as a draft. Mark it as sent when it has gone to the supplier." />
      <Card>
        <div className="grid gap-3 p-4 sm:grid-cols-3">
          <label className="text-sm font-medium">Supplier
            <select className={field} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Choose…</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">Deliver to
            <select className={field} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              {allowed.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">Expected delivery
            <input className={field} type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
          </label>
          <label className="text-sm font-medium sm:col-span-3">Note for the supplier
            <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
          </label>
        </div>
      </Card>

      <Card title="Products">
        <div className="relative p-4">
          <input className={field} placeholder="Search by name, generic, SKU or barcode to add a product" value={search} onChange={(e) => setSearch(e.target.value)} />
          {results.length > 0 && (
            <ul className="absolute inset-x-4 z-10 mt-1 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-lg">
              {results.map((p) => (
                <li key={p.productId}>
                  <button type="button" onClick={() => add(p)} className="flex w-full justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-teal-50">
                    <span><span className="font-medium">{p.name}</span> <span className="text-slate-500">· {p.genericName}</span></span>
                    <span className="whitespace-nowrap text-slate-500">{naira(p.packCostKobo)} / pack</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {lines.map((l, i) => (
            <li key={l.product.productId} className="grid grid-cols-[1fr_5rem_7rem_auto] items-center gap-3 px-4 py-2 text-sm">
              <div>
                <div className="font-medium">{l.product.name}</div>
                <div className="text-xs text-slate-500">{packOf(l.product.packSize, l.product.unitName)} · {naira(l.product.packCostKobo)} per pack</div>
              </div>
              <input
                aria-label={`Packs of ${l.product.name}`} className={field} type="number" min={1} value={l.packs}
                onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, packs: e.target.value } : x)))}
              />
              <div className="text-right font-medium">{naira(BigInt(l.product.packCostKobo) * BigInt(Number(l.packs) || 0))}</div>
              <button type="button" className="text-slate-400 hover:text-red-600" aria-label="Remove" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</button>
            </li>
          ))}
          {lines.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">No products yet.</li>}
        </ul>
        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm font-semibold">
          <span>Total at usual cost</span>
          <span>{naira(total)}</span>
        </div>
      </Card>

      <ErrorText error={error} />
      <div className="flex gap-2">
        <button className={primaryBtn} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save draft'}</button>
        <a href="#/orders" className={secondaryBtn}>Cancel</a>
      </div>
    </>
  );
}
