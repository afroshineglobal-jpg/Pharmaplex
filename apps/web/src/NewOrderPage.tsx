import { useEffect, useState } from 'react';
import type { SessionUser, StockRowDto, SupplierComparison, SupplierDto } from '@pharmaplex/contracts';
import { api, ApiError } from './api';
import { naira, packOf } from './format';
import { go } from './router';
import { useLocations } from './StockPage';
import { purchasing, RatingFacts, Stars } from './supplierRating';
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
  const [comparison, setComparison] = useState<SupplierComparison | null>(null);
  const productKey = lines.map((l) => l.product.productId).sort().join(',');
  useEffect(() => {
    if (!productKey) return setComparison(null);
    purchasing.compare(productKey.split(',')).then((r) => setComparison(r.data)).catch(() => setComparison(null));
  }, [productKey]);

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
  /** A line's price: the chosen supplier's catalogue price, else the product's usual cost. */
  const priceFor = (supplier: string, l: Line) => {
    const p = comparison?.suppliers.find((x) => x.supplierId === supplier)?.prices[l.product.productId];
    return p ? { kobo: BigInt(p.packCostKobo), minPacks: p.minPacks, listed: true } : { kobo: BigInt(l.product.packCostKobo), minPacks: 1, listed: false };
  };
  const packsOf = (l: Line) => Math.max(0, Number(l.packs) || 0);
  const totalFor = (supplier: string) => lines.reduce((t, l) => t + priceFor(supplier, l).kobo * BigInt(packsOf(l)), 0n);
  const total = totalFor(supplierId);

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
        // Priced as compared on screen: the chosen supplier's catalogue, else the usual cost.
        lines: lines.map((l) => ({
          productId: l.product.productId, packs: Math.max(1, Number(l.packs) || 1),
          packCostKobo: priceFor(supplierId, l).kobo.toString(),
        })),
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
      <PageTitle title="New purchase order" subtitle="Add the products, compare suppliers on price and rating, then save a draft." />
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
                <div className="text-xs text-slate-500">
                  {packOf(l.product.packSize, l.product.unitName)} · {naira(priceFor(supplierId, l).kobo)} per pack
                  {supplierId && !priceFor(supplierId, l).listed && <span className="text-amber-700"> · not in this supplier's catalogue, usual cost</span>}
                  {supplierId && packsOf(l) < priceFor(supplierId, l).minPacks && <span className="text-red-600"> · they sell at least {priceFor(supplierId, l).minPacks} packs</span>}
                </div>
              </div>
              <input
                aria-label={`Packs of ${l.product.name}`} className={field} type="number" min={1} value={l.packs}
                onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, packs: e.target.value } : x)))}
              />
              <div className="text-right font-medium">{naira(priceFor(supplierId, l).kobo * BigInt(packsOf(l)))}</div>
              <button type="button" className="text-slate-400 hover:text-red-600" aria-label="Remove" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</button>
            </li>
          ))}
          {lines.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">No products yet.</li>}
        </ul>
        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm font-semibold">
          <span>{supplierId ? `Total from ${suppliers.find((x) => x.id === supplierId)?.name ?? 'this supplier'}` : 'Total at usual cost'}</span>
          <span>{naira(total)}</span>
        </div>
      </Card>

      {comparison && lines.length > 0 && (
        <CompareSuppliers comparison={comparison} lines={lines} selected={supplierId} onSelect={setSupplierId} totalFor={totalFor} priceFor={priceFor} packsOf={packsOf} />
      )}

      <ErrorText error={error} />
      <div className="flex gap-2">
        <button className={primaryBtn} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save draft'}</button>
        <a href="#/orders" className={secondaryBtn}>Cancel</a>
      </div>
    </>
  );
}

type PriceFor = (supplier: string, l: Line) => { kobo: bigint; minPacks: number; listed: boolean };

/** Every supplier side by side for the products on this order: price, cover and rating. */
function CompareSuppliers({ comparison, lines, selected, onSelect, totalFor, priceFor, packsOf }: {
  comparison: SupplierComparison; lines: Line[]; selected: string; onSelect: (id: string) => void;
  totalFor: (supplier: string) => bigint; priceFor: PriceFor; packsOf: (l: Line) => number;
}) {
  const rows = comparison.suppliers
    .map((s) => ({ s, covered: lines.filter((l) => priceFor(s.supplierId, l).listed).length, total: totalFor(s.supplierId) }))
    .filter((r) => r.covered > 0)
    .sort((a, b) => b.covered - a.covered || Number(a.total - b.total));
  const full = rows.filter((r) => r.covered === lines.length);
  const cheapest = full.reduce<(typeof rows)[number] | null>((best, r) => (!best || r.total < best.total ? r : best), null);
  const topRated = rows.reduce<(typeof rows)[number] | null>((best, r) => ((r.s.score ?? -1) > (best?.s.score ?? -1) ? r : best), null);

  return (
    <Card title="Compare suppliers">
      {rows.length === 0 ? (
        <p className="p-4 text-sm text-slate-500">No supplier lists these products in its catalogue yet. Choose a supplier above; the usual cost is used.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map(({ s, covered, total }) => {
            const short = lines.filter((l) => priceFor(s.supplierId, l).listed && packsOf(l) < priceFor(s.supplierId, l).minPacks);
            return (
              <li key={s.supplierId}>
                <label className={`grid cursor-pointer gap-3 px-4 py-3 sm:grid-cols-[auto_1fr_auto] ${selected === s.supplierId ? 'bg-teal-50' : 'hover:bg-slate-50'}`}>
                  <input type="radio" name="supplier" className="mt-1" checked={selected === s.supplierId} onChange={() => onSelect(s.supplierId)} />
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{s.name}</span>
                      <Stars score={s.score} />
                      {cheapest?.s.supplierId === s.supplierId && <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-800">Best price</span>}
                      {topRated?.s.supplierId === s.supplierId && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Top rated</span>}
                    </div>
                    <RatingFacts card={s} />
                    <div className="text-xs text-slate-500">
                      Prices {covered} of {lines.length} products · delivers in {s.leadTimeDays} days · pay in {s.paymentTermsDays} days
                      {s.ownerNote ? ` · “${s.ownerNote}”` : ''}
                    </div>
                    {short.length > 0 && <div className="text-xs text-red-600">Minimum order: {short.map((l) => `${priceFor(s.supplierId, l).minPacks} packs of ${l.product.name}`).join(', ')}</div>}
                  </div>
                  <div className="text-right">
                    <div className="font-semibold">{naira(total)}</div>
                    {covered < lines.length && <div className="text-xs text-amber-700">{lines.length - covered} at usual cost</div>}
                  </div>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
