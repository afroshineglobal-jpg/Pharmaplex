import { useEffect, useState, type FormEvent } from 'react';
import type { ShelfDetailDto, ShelfDto, SessionUser } from '@pharmaplex/contracts';
import { api } from './api';
import { naira, packs } from './format';
import { go } from './router';
import { useLocations } from './StockPage';
import { toneFor } from './categories';
import { Card, ErrorText, field, Loading, PageTitle, primaryBtn, secondaryBtn } from './ui';

const RACK_TONES = [
  'from-sky-500 to-indigo-500', 'from-orange-500 to-rose-500', 'from-emerald-500 to-teal-500', 'from-violet-500 to-fuchsia-500',
  'from-amber-400 to-orange-500', 'from-cyan-500 to-sky-500', 'from-pink-500 to-rose-400', 'from-lime-500 to-emerald-500',
];
const KEEPERS = ['OWNER', 'PHARMACIST', 'STOREKEEPER'];
const PRINT_ONLY = '@media print { body * { visibility: hidden; } .print-area, .print-area * { visibility: visible; } .print-area { position: absolute; left: 0; top: 0; width: 100%; } }';

function groupByRack(shelves: ShelfDto[]) {
  const racks = new Map<string, ShelfDto[]>();
  for (const s of shelves) racks.set(s.rack, [...(racks.get(s.rack) ?? []), s]);
  // Racks A, B, C… first, then other areas such as the fridge.
  const isRack = (name: string) => /^Rack /.test(name);
  return [...racks].sort(([a], [b]) => (isRack(a) === isRack(b) ? a.localeCompare(b, 'en', { numeric: true }) : isRack(a) ? -1 : 1));
}

export function ShelvesPage({ user, initialLocation }: { user: SessionUser; initialLocation: string | null }) {
  const locations = useLocations();
  const [locationId, setLocationId] = useState(initialLocation ?? user.locationId ?? '');
  const [shelves, setShelves] = useState<ShelfDto[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [labels, setLabels] = useState(false);
  useEffect(() => { if (!locationId && locations[0]) setLocationId(locations[0].id); }, [locations.length]);
  const load = () => { if (locationId) api.shelves(locationId).then(setShelves).catch(() => setShelves([])); };
  useEffect(() => { setShelves(null); load(); }, [locationId]);

  const canEdit = KEEPERS.includes(user.role) && (user.role === 'OWNER' || user.locationId === locationId);
  const location = locations.find((l) => l.id === locationId);
  const racks = groupByRack(shelves ?? []);
  const placed = (shelves ?? []).reduce((t, s) => t + s.productCount, 0);

  return (
    <>
      <PageTitle
        title="Racks and shelves"
        subtitle="Where every product is kept, so anyone can find it fast"
        actions={<>
          {shelves && shelves.length > 0 && <button className={secondaryBtn} onClick={() => setLabels(true)}>Print shelf labels</button>}
          {canEdit && <button className={primaryBtn} onClick={() => setAdding((a) => !a)}>Add a shelf</button>}
        </>}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium">Location
          <select className={field} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        {shelves && (
          <div className="rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 p-3 text-white shadow-sm sm:col-span-2">
            <div className="text-sm text-indigo-100">{location?.name}</div>
            <div className="text-lg font-bold">{racks.length} racks · {shelves.length} shelves · {placed} products placed</div>
          </div>
        )}
      </div>
      {adding && locationId && <AddShelf locationId={locationId} onAdded={() => { setAdding(false); load(); }} />}
      {!shelves ? <Loading /> : shelves.length === 0 ? (
        <Card><p className="p-6 text-sm text-slate-500">No shelves here yet.{canEdit ? ' Add the first one above.' : ''}</p></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {racks.map(([rack, list], i) => (
            <section key={rack} className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
              <div className={`bg-gradient-to-r ${RACK_TONES[i % RACK_TONES.length]} px-4 py-2.5 text-white`}>
                <h2 className="font-bold">{rack}</h2>
              </div>
              <ul className="grid grid-cols-2 gap-2 p-3">
                {list.map((s) => (
                  <li key={s.id}>
                    <button onClick={() => go(`/shelves/${s.id}`)} className="h-full w-full rounded-xl bg-slate-50 p-3 text-left ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:bg-white hover:shadow-md">
                      <div className="font-mono text-2xl font-black text-slate-900">{s.code}</div>
                      <div className="truncate text-sm text-slate-600">{s.label ?? '—'}</div>
                      <div className="mt-1 flex flex-wrap gap-1 text-xs">
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-700">{s.productCount} {s.productCount === 1 ? 'product' : 'products'}</span>
                        {s.emptyCount > 0 && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">{s.emptyCount} empty</span>}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {labels && shelves && <LabelSheet locationName={location?.name ?? ''} shelves={shelves} onClose={() => setLabels(false)} />}
    </>
  );
}

function AddShelf({ locationId, onAdded }: { locationId: string; onAdded: () => void }) {
  const [code, setCode] = useState('');
  const [rack, setRack] = useState('');
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.createShelf({ locationId, code, rack, ...(label.trim() ? { label } : {}) });
      onAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the shelf');
    }
  };
  return (
    <Card title="Add a shelf">
      <form onSubmit={submit} className="grid gap-3 p-4 sm:grid-cols-4 sm:items-end">
        <label className="text-sm font-medium">Code<input className={field} value={code} onChange={(e) => setCode(e.target.value)} placeholder="C-3" required /></label>
        <label className="text-sm font-medium">Rack or area<input className={field} value={rack} onChange={(e) => setRack(e.target.value)} placeholder="Rack C" required /></label>
        <label className="text-sm font-medium">What goes there<input className={field} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Cough and cold" /></label>
        <button className={primaryBtn}>Add shelf</button>
        {error && <div className="sm:col-span-4"><ErrorText error={error} /></div>}
      </form>
    </Card>
  );
}

/** One label per shelf, to stick on the rack. */
function LabelSheet({ locationName, shelves, onClose }: { locationName: string; shelves: ShelfDto[]; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-30 overflow-y-auto bg-slate-900/50 p-4 print:static print:bg-white print:p-0" role="dialog" aria-modal="true" aria-label="Shelf labels">
      <style>{PRINT_ONLY}</style>
      <div className="mx-auto max-w-3xl rounded-2xl bg-white p-5 shadow-xl print:shadow-none">
        <div className="mb-4 flex items-center justify-between print:hidden">
          <h2 className="text-lg font-semibold">Shelf labels · {locationName}</h2>
          <div className="flex gap-2">
            <button className={primaryBtn} onClick={() => window.print()}>Print</button>
            <button className={secondaryBtn} onClick={onClose}>Close</button>
          </div>
        </div>
        <div className="print-area grid grid-cols-2 gap-3 sm:grid-cols-3">
          {shelves.map((s) => (
            <div key={s.id} className="break-inside-avoid rounded-lg border-2 border-slate-900 p-3 text-center">
              <div className="text-xs uppercase tracking-wider text-slate-500">{s.rack}</div>
              <div className="font-mono text-4xl font-black text-slate-900">{s.code}</div>
              <div className="text-sm font-medium text-slate-700">{s.label ?? ''}</div>
              <div className="mt-1 text-[10px] text-slate-400">{locationName}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ShelfPage({ shelfId }: { shelfId: string }) {
  const [s, setS] = useState<ShelfDetailDto | null>(null);
  useEffect(() => { api.shelf(shelfId).then(setS).catch(() => setS(null)); }, [shelfId]);
  if (!s) return <Loading />;
  return (
    <>
      <div className="print:hidden"><a href={`#/shelves?location=${s.locationId}`} className="text-sm text-teal-700">← Racks and shelves</a></div>
      <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 p-5 text-white shadow-lg">
        <div className="grid h-20 w-24 place-items-center rounded-xl bg-white/15 font-mono text-3xl font-black ring-1 ring-white/30">{s.code}</div>
        <div>
          <div className="text-sm text-indigo-100">{s.locationName} · {s.rack}</div>
          <h1 className="text-2xl font-bold">{s.label ?? `Shelf ${s.code}`}</h1>
          <div className="text-sm text-indigo-100">{s.productCount} products{s.emptyCount ? ` · ${s.emptyCount} with nothing on hand` : ''}</div>
        </div>
      </div>
      <Card title="What is kept here">
        <ul className="divide-y divide-slate-100">
          {s.products.map((p) => (
            <li key={p.productId}>
              <button onClick={() => go(`/stock/${p.productId}`)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-slate-50">
                <span className={`h-9 w-1.5 shrink-0 rounded-full bg-gradient-to-b ${toneFor(p.category)}`} aria-hidden />
                <span className="flex-1">
                  <span className="block font-medium">{p.name}</span>
                  <span className="block text-xs text-slate-500">{p.sku}{p.barcode ? ` · ${p.barcode}` : ''} · {naira(p.packPriceKobo)} a pack</span>
                </span>
                <span className={`text-right font-medium ${p.onHand === 0 ? 'text-rose-600' : ''}`}>{p.onHand === 0 ? 'None on hand' : packs(p.onHand, p.packSize, p.unitName)}</span>
              </button>
            </li>
          ))}
          {s.products.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">Nothing is kept here yet. Open a product and choose this shelf.</li>}
        </ul>
      </Card>
    </>
  );
}

/** A product's home shelf at each location, with a picker for people who arrange the shelves. */
export function ProductPlacements({ user, productId, placements, onChanged }: {
  user: SessionUser; productId: string; placements: { locationId: string; shelfId: string; shelfCode: string; rack: string }[]; onChanged: () => void;
}) {
  const locations = useLocations();
  const [editing, setEditing] = useState<string | null>(null);
  const [options, setOptions] = useState<ShelfDto[]>([]);
  const [error, setError] = useState('');
  const canEditAt = (locationId: string) => KEEPERS.includes(user.role) && (user.role === 'OWNER' || user.locationId === locationId);
  const startEdit = (locationId: string) => { setEditing(locationId); setError(''); api.shelves(locationId).then(setOptions).catch(() => setOptions([])); };
  const choose = async (locationId: string, shelfId: string) => {
    try {
      await api.setPlacement(productId, { locationId, shelfId: shelfId || null });
      setEditing(null);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change the shelf');
    }
  };
  return (
    <Card title="Where it is kept">
      <ul className="grid gap-2 p-4 sm:grid-cols-3">
        {locations.map((l) => {
          const p = placements.find((x) => x.locationId === l.id);
          return (
            <li key={l.id} className="rounded-xl bg-indigo-50/60 p-3 ring-1 ring-indigo-100">
              <div className="text-xs text-slate-500">{l.name}</div>
              {editing === l.id ? (
                <select autoFocus className={field} value={options.length ? p?.shelfId ?? '' : ''} disabled={!options.length} onChange={(e) => choose(l.id, e.target.value)} aria-label={`Shelf at ${l.name}`}>
                  <option value="">Not on a shelf</option>
                  {options.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.label ?? s.rack}</option>)}
                </select>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  {p ? (
                    <button onClick={() => go(`/shelves/${p.shelfId}`)} className="text-left">
                      <span className="font-mono text-xl font-black text-indigo-800">📍 {p.shelfCode}</span>
                      <span className="block text-xs text-slate-500">{p.rack}</span>
                    </button>
                  ) : <span className="text-sm text-slate-400">Not on a shelf</span>}
                  {canEditAt(l.id) && <button onClick={() => startEdit(l.id)} className="text-xs text-teal-700 hover:underline">Change</button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {error && <div className="px-4 pb-4"><ErrorText error={error} /></div>}
    </Card>
  );
}
