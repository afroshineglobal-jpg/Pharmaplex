import { useEffect, useState } from 'react';
import type { CatalogueItem, SessionUser, StockRowDto, SupplierScorecard } from '@pharmaplex/contracts';
import { ApiError } from '@pharmaplex/api-client';
import { api } from './api';
import { money, packOf, parseMoney, sym } from './format';
import { permissionsOf } from './layout/nav';
import { purchasing, RatingFacts, Stars } from './supplierRating';
import { Badge, Card, ErrorText, field, Loading, PageTitle, primaryBtn, secondaryBtn } from './ui';

const toInput = (minor: string) => (Number(minor) / 100).toFixed(2);

/** One supplier: its rating, the owner's stars, and its price catalogue. */
export function SupplierCataloguePage({ user, supplierId }: { user: SessionUser; supplierId: string }) {
  const canEdit = permissionsOf(user).includes('suppliers.manage');
  const [card, setCard] = useState<SupplierScorecard | null>(null);
  const [items, setItems] = useState<CatalogueItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    purchasing.scorecards().then((r) => setCard(r.data.find((c) => c.supplierId === supplierId) ?? null)).catch(() => setCard(null));
    purchasing.catalogue(supplierId).then((r) => setItems(r.data)).catch(() => setItems([]));
  };
  useEffect(load, [supplierId]);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'Could not save. Try again.');

  return (
    <>
      <div><a href="#/suppliers" className="text-sm text-teal-700">← Suppliers</a></div>
      <PageTitle
        title={card?.name ?? 'Supplier'}
        subtitle={card ? `${card.city} · delivers in ${card.leadTimeDays} days · pay in ${card.paymentTermsDays} days` : undefined}
        actions={<a className={secondaryBtn} href={`#/orders?supplier=${supplierId}`}>Purchase orders</a>}
      />
      {card && <RatingCard card={card} canEdit={canEdit} onSaved={setCard} onError={fail} />}
      <ErrorText error={error} />
      {!items ? <Loading /> : <Catalogue supplierId={supplierId} items={items} canEdit={canEdit} onChange={load} onError={fail} />}
    </>
  );
}

function RatingCard({ card, canEdit, onSaved, onError }: {
  card: SupplierScorecard; canEdit: boolean; onSaved: (c: SupplierScorecard) => void; onError: (e: unknown) => void;
}) {
  const [stars, setStars] = useState<number | null>(card.ownerStars);
  const [note, setNote] = useState(card.ownerNote ?? '');
  const [busy, setBusy] = useState(false);
  const save = async (value: number | null) => {
    setStars(value);
    setBusy(true);
    try {
      onSaved((await purchasing.rate(card.supplierId, { stars: value, note: note || null })).data);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Rating">
      <div className="grid gap-4 p-4 md:grid-cols-[auto_1fr]">
        <div className="space-y-1">
          <Stars score={card.score} size="lg" />
          <RatingFacts card={card} />
          <p className="text-xs text-slate-500">From {card.deliveries} deliveries in the last year, prices against other suppliers, and your own score.</p>
        </div>
        <div className="space-y-2 text-sm">
          <div className="font-medium">Your score</div>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n} type="button" disabled={!canEdit || busy} aria-label={`${n} stars`}
                onClick={() => save(n)}
                className={`text-2xl leading-none ${stars !== null && n <= stars ? 'text-amber-400' : 'text-slate-300'} ${canEdit ? 'hover:scale-110' : ''}`}
              >★</button>
            ))}
            {canEdit && stars !== null && <button type="button" className="ml-2 text-xs text-slate-500 underline" onClick={() => save(null)}>Clear</button>}
          </div>
          {canEdit && (
            <div className="flex gap-2">
              <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="A note on this supplier (optional)" maxLength={300} />
              <button className={secondaryBtn} disabled={busy} onClick={() => save(stars)}>Save note</button>
            </div>
          )}
          {!canEdit && card.ownerNote && <p className="text-slate-600">“{card.ownerNote}”</p>}
        </div>
      </div>
    </Card>
  );
}

function Catalogue({ supplierId, items, canEdit, onChange, onError }: {
  supplierId: string; items: CatalogueItem[]; canEdit: boolean; onChange: () => void; onError: (e: unknown) => void;
}) {
  const [editing, setEditing] = useState<{ productId: string; name: string; price: string; minPacks: string; sku: string } | null>(null);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<StockRowDto[]>([]);
  useEffect(() => {
    if (search.trim().length < 2) return setResults([]);
    const t = setTimeout(() => api.stock(undefined, search).then((r) => setResults(r.slice(0, 8))).catch(() => setResults([])), 250);
    return () => clearTimeout(t);
  }, [search]);

  const save = async () => {
    if (!editing) return;
    const price = parseMoney(editing.price);
    if (!price || price === '0') return onError(new Error('price'));
    try {
      await purchasing.saveItem(supplierId, editing.productId, {
        packCostKobo: price, minPacks: Math.max(1, Number(editing.minPacks) || 1), supplierSku: editing.sku || null,
      });
      setEditing(null);
      onChange();
    } catch (e) {
      onError(e);
    }
  };
  const remove = async (productId: string) => {
    try {
      await purchasing.removeItem(supplierId, productId);
      onChange();
    } catch (e) {
      onError(e);
    }
  };

  return (
    <Card title={`Price catalogue (${items.length})`}>
      {canEdit && (
        <div className="relative border-b border-slate-100 p-4">
          <input className={field} placeholder="Search a product to add it to this supplier's catalogue" value={search} onChange={(e) => setSearch(e.target.value)} />
          {results.length > 0 && (
            <ul className="absolute inset-x-4 z-10 mt-1 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-lg">
              {results.map((p) => (
                <li key={p.productId}>
                  <button type="button" className="flex w-full justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-teal-50"
                    onClick={() => { setEditing({ productId: p.productId, name: p.name, price: toInput(p.packCostKobo), minPacks: '1', sku: '' }); setSearch(''); setResults([]); }}>
                    <span className="font-medium">{p.name}</span>
                    <span className="text-slate-500">usual cost {money(p.packCostKobo)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {editing && (
        <div className="grid items-end gap-3 border-b border-slate-100 bg-teal-50/50 p-4 sm:grid-cols-[1fr_9rem_7rem_9rem_auto]">
          <div className="text-sm font-medium">{editing.name}</div>
          <label className="text-sm font-medium">Price a pack ({sym()})<input className={field} inputMode="decimal" value={editing.price} onChange={(e) => setEditing({ ...editing, price: e.target.value })} /></label>
          <label className="text-sm font-medium">Min. packs<input className={field} type="number" min={1} value={editing.minPacks} onChange={(e) => setEditing({ ...editing, minPacks: e.target.value })} /></label>
          <label className="text-sm font-medium">Their code<input className={field} value={editing.sku} onChange={(e) => setEditing({ ...editing, sku: e.target.value })} placeholder="Optional" /></label>
          <div className="flex gap-2">
            <button className={primaryBtn} onClick={save}>Save</button>
            <button className={secondaryBtn} onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2">Product</th>
              <th className="px-4 py-2 text-right">Their price</th>
              <th className="px-4 py-2 text-right">Usual cost</th>
              <th className="px-4 py-2">Against others</th>
              <th className="px-4 py-2 text-right">Min. order</th>
              {canEdit && <th className="px-4 py-2" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((i) => {
              const diff = (Number(i.packCostKobo) - Number(i.bestPriceKobo)) / Number(i.bestPriceKobo);
              return (
                <tr key={i.productId}>
                  <td className="px-4 py-2">
                    <div className="font-medium">{i.name}</div>
                    <div className="text-xs text-slate-500">{i.sku} · {packOf(i.packSize, i.unitName)}{i.supplierSku ? ` · their code ${i.supplierSku}` : ''}</div>
                  </td>
                  <td className="px-4 py-2 text-right font-semibold">{money(i.packCostKobo)}</td>
                  <td className="px-4 py-2 text-right text-slate-500">{money(i.usualCostKobo)}</td>
                  <td className="px-4 py-2">{diff <= 0 ? <Badge tone="teal">Cheapest</Badge> : <Badge tone="amber">{`+${Math.round(diff * 100)}% vs best`}</Badge>}</td>
                  <td className="px-4 py-2 text-right">{i.minPacks} {i.minPacks === 1 ? 'pack' : 'packs'}</td>
                  {canEdit && (
                    <td className="whitespace-nowrap px-4 py-2 text-right">
                      <button className="text-teal-700 hover:underline" onClick={() => setEditing({ productId: i.productId, name: i.name, price: toInput(i.packCostKobo), minPacks: String(i.minPacks), sku: i.supplierSku ?? '' })}>Edit</button>
                      <button className="ml-3 text-slate-400 hover:text-red-600" aria-label={`Remove ${i.name}`} onClick={() => remove(i.productId)}>✕</button>
                    </td>
                  )}
                </tr>
              );
            })}
            {items.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-slate-500">No prices yet. Search a product above to add one.</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
