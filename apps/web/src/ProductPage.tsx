import { ProductPhotos } from './features/commerce/product-photos';
import { permissionsOf } from './layout/nav';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { LocationDto, ProductStockDto, SessionUser, TransferResultDto } from '@pharmaplex/contracts';
import { api, ApiError } from './api';
import { formatDate, naira, packOf, packs } from './format';
import { go } from './router';
import { ProductPlacements } from './ShelvesPage';
import { useLocations } from './StockPage';
import { forgetInfo, InfoCard } from './ProductInfo';
import type { ProductInfoDto } from '@pharmaplex/contracts';
import { Card, ErrorText, ExpiryBadge, field, Loading, primaryBtn, secondaryBtn } from './ui';

type Panel = 'none' | 'receive' | 'transfer';

export function ProductPage({ user, productId, openReceive = false }: { user: SessionUser; productId: string; openReceive?: boolean }) {
  const locations = useLocations();
  const [data, setData] = useState<ProductStockDto | null>(null);
  const [panel, setPanel] = useState<Panel>(openReceive ? 'receive' : 'none');
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    api.productStock(productId).then(setData).catch(() => setData(null));
  }, [productId]);
  useEffect(load, [load]);

  if (!data) return <Loading />;
  const p = data.product;
  const canEdit = user.role !== 'CASHIER' && user.role !== 'INVESTOR';
  const myLocations = user.role === 'OWNER' ? locations : locations.filter((l) => l.id === user.locationId);

  const totals = locations.map((l) => ({
    location: l,
    qty: data.batches.filter((b) => b.locationId === l.id).reduce((s, b) => s + b.quantity, 0),
  }));

  const done = (message: string) => {
    setPanel('none');
    setNotice(message);
    load();
  };

  return (
    <>
      <div>
        <a href="#/stock" className="text-sm text-teal-700">← Stock</a>
        <h1 className="mt-1 text-xl font-semibold">{p.name}</h1>
        <p className="text-sm text-slate-500">
          {p.genericName} · {p.sku} · {packOf(p.packSize, p.unitName)} · {naira(p.packPriceKobo)} per pack
        </p>
      </div>

      {notice && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{notice}</p>}

      <ProductPhotos productId={productId} tenantSlug={user.tenant.slug} canEdit={permissionsOf(user).includes('stock.manage')} />

      <AboutProduct productId={productId} canEdit={canEdit} />

      <ProductPlacements user={user} productId={productId} placements={data.placements} onChanged={load} />

      <section className="grid gap-3 sm:grid-cols-3">
        {totals.map(({ location, qty }) => (
          <div key={location.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-sm text-slate-500">{location.name}</div>
            <div className={`mt-1 text-lg font-semibold ${location.kind === 'BRANCH' && qty < p.reorderLevel ? 'text-red-700' : ''}`}>
              {packs(qty, p.packSize, p.unitName)}
            </div>
            {location.kind === 'BRANCH' && qty < p.reorderLevel && <div className="text-xs text-red-700">Below reorder level ({packs(p.reorderLevel, p.packSize, p.unitName)})</div>}
          </div>
        ))}
      </section>

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <button className={panel === 'receive' ? primaryBtn : secondaryBtn} onClick={() => setPanel(panel === 'receive' ? 'none' : 'receive')}>Receive stock</button>
          <button className={panel === 'transfer' ? primaryBtn : secondaryBtn} onClick={() => setPanel(panel === 'transfer' ? 'none' : 'transfer')}>Transfer</button>
        </div>
      )}
      {panel === 'receive' && <ReceiveForm product={data} locations={myLocations} onDone={done} />}
      {panel === 'transfer' && <TransferForm product={data} from={myLocations} to={locations} onDone={done} />}

      <Card title="Batches on hand (earliest expiry first)">
        {data.batches.length === 0 ? <p className="px-4 py-6 text-sm text-slate-500">No stock anywhere.</p> : (
          <ul className="divide-y divide-slate-100">
            {data.batches.map((b) => (
              <li key={`${b.batchId}-${b.locationId}`}>
                <button onClick={() => go(`/batch/${b.batchId}`)} className="grid w-full gap-1 px-4 py-3 text-left text-sm hover:bg-slate-50 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-center sm:gap-4">
                  <span className="font-mono font-medium">{b.batchNumber}</span>
                  <span className="text-slate-600">{b.locationName}</span>
                  <span>{packs(b.quantity, p.packSize, p.unitName)}</span>
                  <span className="sm:w-48 sm:text-right"><ExpiryBadge date={b.expiryDate} /></span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function QuantityInputs({ packSize, unitName, value, onChange }: { packSize: number; unitName: string; value: { packs: string; units: string }; onChange: (v: { packs: string; units: string }) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="text-sm font-medium">
        Packs (of {packSize})
        <input className={field} inputMode="numeric" value={value.packs} onChange={(e) => onChange({ ...value, packs: e.target.value.replace(/\D/g, '') })} />
      </label>
      <label className="text-sm font-medium">
        Extra {unitName}s
        <input className={field} inputMode="numeric" value={value.units} onChange={(e) => onChange({ ...value, units: e.target.value.replace(/\D/g, '') })} />
      </label>
    </div>
  );
}

const toUnits = (q: { packs: string; units: string }, packSize: number) => Number(q.packs || 0) * packSize + Number(q.units || 0);
const message = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Try again.');

function ReceiveForm({ product, locations, onDone }: { product: ProductStockDto; locations: LocationDto[]; onDone: (msg: string) => void }) {
  const p = product.product;
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');
  const [batchNumber, setBatchNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [qty, setQty] = useState({ packs: '', units: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!locationId && locations[0]) setLocationId(locations[0].id); }, [locations, locationId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const quantity = toUnits(qty, p.packSize);
    if (quantity <= 0) return setError('Enter a quantity.');
    setBusy(true);
    setError(null);
    try {
      await api.receive({ locationId, productId: p.productId, batchNumber, expiryDate, quantity });
      onDone(`Received ${packs(quantity, p.packSize, p.unitName)} of batch ${batchNumber.toUpperCase()}.`);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Receive stock">
      <form onSubmit={submit} className="space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-medium">
            Into
            <select className={field} value={locationId} onChange={(e) => setLocationId(e.target.value)} required>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">
            Batch number
            <input className={field} value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} required maxLength={40} />
          </label>
          <label className="text-sm font-medium">
            Expiry date
            <input className={field} type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} required />
          </label>
        </div>
        <QuantityInputs packSize={p.packSize} unitName={p.unitName} value={qty} onChange={setQty} />
        <ErrorText error={error} />
        <button className={primaryBtn} disabled={busy}>{busy ? 'Saving…' : 'Receive'}</button>
      </form>
    </Card>
  );
}

function TransferForm({ product, from, to, onDone }: { product: ProductStockDto; from: LocationDto[]; to: LocationDto[]; onDone: (msg: string) => void }) {
  const p = product.product;
  const [fromId, setFromId] = useState(from[0]?.id ?? '');
  const [toId, setToId] = useState('');
  const [qty, setQty] = useState({ packs: '', units: '' });
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TransferResultDto | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!fromId && from[0]) setFromId(from[0].id); }, [from, fromId]);
  const destinations = to.filter((l) => l.id !== fromId);
  useEffect(() => { if (!destinations.some((l) => l.id === toId)) setToId(destinations[0]?.id ?? ''); }, [destinations, toId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const quantity = toUnits(qty, p.packSize);
    if (quantity <= 0) return setError('Enter a quantity.');
    setBusy(true);
    setError(null);
    try {
      setResult(await api.transfer({ fromLocationId: fromId, toLocationId: toId, productId: p.productId, quantity }));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    const toName = to.find((l) => l.id === toId)?.name;
    return (
      <Card title="Transfer done">
        <div className="space-y-3 p-4 text-sm">
          <p>Sent to {toName}, earliest expiry first:</p>
          <ul className="space-y-1">
            {result.picks.map((pk) => (
              <li key={pk.batchId} className="flex flex-wrap gap-2">
                <span className="font-mono font-medium">{pk.batchNumber}</span>
                <span>{packs(pk.quantity, p.packSize, p.unitName)}</span>
                <span className="text-slate-500">expires {formatDate(pk.expiryDate)}</span>
              </li>
            ))}
          </ul>
          <button className={primaryBtn} onClick={() => onDone(`Transferred to ${toName}.`)}>OK</button>
        </div>
      </Card>
    );
  }

  return (
    <Card title="Transfer stock">
      <form onSubmit={submit} className="space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">
            From
            <select className={field} value={fromId} onChange={(e) => setFromId(e.target.value)} required>
              {from.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">
            To
            <select className={field} value={toId} onChange={(e) => setToId(e.target.value)} required>
              {destinations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
        </div>
        <QuantityInputs packSize={p.packSize} unitName={p.unitName} value={qty} onChange={setQty} />
        <p className="text-xs text-slate-500">PharmaPlex picks the batches that expire first, and skips expired stock.</p>
        <ErrorText error={error} />
        <button className={primaryBtn} disabled={busy}>{busy ? 'Moving…' : 'Transfer'}</button>
      </form>
    </Card>
  );
}

/** What the product is, its salts and uses, and other makers of the same salts in stock; editable by stock staff. */
function AboutProduct({ productId, canEdit }: { productId: string; canEdit: boolean }) {
  const [info, setInfo] = useState<ProductInfoDto | null>(null);
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({ description: '', uses: '', manufacturer: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.productInfo(productId).then(setInfo).catch(() => setInfo(null)); }, [productId]);
  if (!info) return null;
  const start = () => { setF({ description: info.description ?? '', uses: info.uses ?? '', manufacturer: info.manufacturer ?? '' }); setEditing(true); setError(null); };
  const save = async () => {
    setBusy(true);
    try { setInfo(await api.updateProductInfo(productId, f)); forgetInfo(); setEditing(false); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <Card title="About this product" actions={canEdit && !editing ? <button className={secondaryBtn} onClick={start}>Edit description</button> : undefined}>
      <div className="p-4">
        {editing ? (
          <div className="space-y-3">
            <label className="block text-sm font-medium">Manufacturer<input className={field} value={f.manufacturer} onChange={(e) => setF({ ...f, manufacturer: e.target.value })} maxLength={120} /></label>
            <label className="block text-sm font-medium">General characteristics
              <textarea className={field} rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={800}
                placeholder="What it is, how it is taken, notable cautions" />
            </label>
            <label className="block text-sm font-medium">Major uses
              <textarea className={field} rows={2} value={f.uses} onChange={(e) => setF({ ...f, uses: e.target.value })} maxLength={500} />
            </label>
            <p className="text-xs text-slate-500">The salts come from the generic name: {info.genericName}.</p>
            <div className="flex items-center gap-2">
              <button className={primaryBtn} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
              <button className={secondaryBtn} onClick={() => setEditing(false)}>Cancel</button>
              <ErrorText error={error} />
            </div>
          </div>
        ) : <InfoCard info={info} compact onPick={(id) => go(`/stock/${id}`)} />}
      </div>
    </Card>
  );
}
