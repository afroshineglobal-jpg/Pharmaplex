import { Fragment, useEffect, useState } from 'react';
import { STOCK_IMPORT_COLUMNS, type StockImportResultDto, type StockRowDto } from '@pharmaplex/contracts';
import { api } from './api';
import { splitCsv } from './csv';
import { naira, packs, sym, taxName } from './format';
import { useCategoryNames } from './features/settings/use-categories';
import { Modal } from './Modal';
import { go } from './router';
import { Card, ErrorText, field, primaryBtn, secondaryBtn } from './ui';

/** Pick a product, then receive a batch of it on its page. */
export function AddStockDialog({ onClose, onNewProduct }: { onClose: () => void; onNewProduct: () => void }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<StockRowDto[]>([]);
  useEffect(() => {
    if (!q.trim()) return setRows([]);
    const t = setTimeout(() => api.stock(undefined, q.trim()).then((r) => setRows(r.slice(0, 15))).catch(() => setRows([])), 200);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <Modal title="Add stock" onClose={onClose}>
      <div className="space-y-3 p-5 text-sm">
        <p className="text-slate-600">Find the product, then enter the batch number, expiry date and quantity. Buying from a supplier? Use a purchase order instead, so the delivery is matched to the order.</p>
        <input autoFocus className={field} placeholder="Scan a barcode or type a name" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg ring-1 ring-slate-200">
          {rows.map((r) => (
            <li key={r.productId}>
              <button className="w-full px-3 py-2 text-left hover:bg-slate-50" onClick={() => go(`/stock/${r.productId}?receive=1`)}>
                <div className="font-medium">{r.name}</div>
                <div className="text-xs text-slate-500">{r.sku} · {packs(r.onHand, r.packSize, r.unitName)} on hand</div>
              </button>
            </li>
          ))}
          {q.trim() && rows.length === 0 && <li className="px-3 py-3 text-slate-500">Not in the catalogue yet.</li>}
        </ul>
        <button className={secondaryBtn} onClick={onNewProduct}>+ Add a new product</button>
      </div>
    </Modal>
  );
}

const FORMS = ['Tablet', 'Capsule', 'Syrup', 'Suspension', 'Injection', 'Cream', 'Ointment', 'Drops', 'Inhaler', 'Sachet', 'Device', 'Other'];

/** A new product in the catalogue. Once saved, stock can be received on its page. */
export function AddProductForm({ onCancel }: { onCancel: () => void }) {
  const [f, setF] = useState({
    name: '', genericName: '', strength: '', dosageForm: 'Tablet', category: '', manufacturer: '', nafdacNumber: '', barcode: '', sku: '',
    unitName: 'tablet', packSize: '1', packPrice: '', packCost: '', reorderPacks: '', sellLooseUnits: false, vatExempt: true, prescriptionOnly: false,
    description: '', uses: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const categories = useCategoryNames();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const kobo = (n: string) => { const t = n.replace(/[^\d.]/g, ''); return /^\d+(\.\d{1,2})?$/.test(t) ? String(Math.round(Number(t) * 100)) : null; };
  const save = async () => {
    setError(null);
    const packSize = Number(f.packSize), price = kobo(f.packPrice), cost = kobo(f.packCost);
    if (!Number.isInteger(packSize) || packSize < 1) return setError('Units in a pack must be a whole number, 1 or more');
    if (!price || !cost) return setError('Enter the selling price and the cost of one pack');
    setBusy(true);
    try {
      const made = await api.createProduct({
        name: f.name, genericName: f.genericName, strength: f.strength, dosageForm: f.dosageForm, category: f.category,
        manufacturer: f.manufacturer, nafdacNumber: f.nafdacNumber, barcode: f.barcode, sku: f.sku, unitName: f.unitName, packSize,
        packPriceKobo: price, packCostKobo: cost, sellLooseUnits: f.sellLooseUnits, vatExempt: f.vatExempt, prescriptionOnly: f.prescriptionOnly,
        reorderLevel: (Number(f.reorderPacks) || 0) * packSize, description: f.description, uses: f.uses,
      });
      go(`/stock/${made.productId}?receive=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the product');
      setBusy(false);
    }
  };
  const check = (k: 'sellLooseUnits' | 'vatExempt' | 'prescriptionOnly', label: string) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />{label}</label>
  );
  return (
    <Card title="New product">
      <div className="grid gap-3 p-4 sm:grid-cols-3">
        <label className="text-sm font-medium sm:col-span-2">Product name, with strength<input className={field} value={f.name} onChange={set('name')} placeholder="Amoxil 500mg" /></label>
        <label className="text-sm font-medium">Generic name<input className={field} value={f.genericName} onChange={set('genericName')} placeholder="Amoxicillin" /></label>
        <label className="text-sm font-medium">Strength (optional)<input className={field} value={f.strength} onChange={set('strength')} placeholder="500mg" /></label>
        <label className="text-sm font-medium">Form
          <select className={field} value={f.dosageForm} onChange={set('dosageForm')}>{FORMS.map((x) => <option key={x}>{x}</option>)}</select>
        </label>
        <label className="text-sm font-medium">Category
          {categories.length > 0 ? (
            <select className={field} value={f.category} onChange={set('category')}>
              <option value="">Choose…</option>
              {categories.map((c) => <option key={c}>{c}</option>)}
            </select>
          ) : <input className={field} value={f.category} onChange={set('category')} placeholder="Antibiotic" />}
          <span className="mt-1 block text-xs font-normal text-slate-500">The list is managed in Settings → Categories.</span>
        </label>
        <label className="text-sm font-medium">Smallest unit sold<input className={field} value={f.unitName} onChange={set('unitName')} placeholder="tablet, bottle, tube" /></label>
        <label className="text-sm font-medium">Units in one pack<input className={field} inputMode="numeric" value={f.packSize} onChange={set('packSize')} /></label>
        <label className="text-sm font-medium">Low stock below (packs, optional)<input className={field} inputMode="numeric" value={f.reorderPacks} onChange={set('reorderPacks')} /></label>
        <label className="text-sm font-medium">Selling price of a pack ({sym()})<input className={field} inputMode="decimal" value={f.packPrice} onChange={set('packPrice')} /></label>
        <label className="text-sm font-medium">Cost of a pack ({sym()})<input className={field} inputMode="decimal" value={f.packCost} onChange={set('packCost')} /></label>
        <label className="text-sm font-medium">Barcode (optional)<input className={field} value={f.barcode} onChange={set('barcode')} placeholder="Scan it here" /></label>
        <label className="text-sm font-medium">SKU (optional)<input className={field} value={f.sku} onChange={set('sku')} placeholder="Left empty: next PX- number" /></label>
        <label className="text-sm font-medium">Manufacturer (optional)<input className={field} value={f.manufacturer} onChange={set('manufacturer')} /></label>
        <label className="text-sm font-medium">NAFDAC number (optional)<input className={field} value={f.nafdacNumber} onChange={set('nafdacNumber')} /></label>
        <label className="text-sm font-medium sm:col-span-3">General characteristics (optional, shown when staff hover over the product)
          <textarea className={field} rows={2} value={f.description} onChange={set('description')} maxLength={800} placeholder="What it is, how it is taken, notable cautions" />
        </label>
        <label className="text-sm font-medium sm:col-span-3">Major uses (optional)
          <textarea className={field} rows={2} value={f.uses} onChange={set('uses')} maxLength={500} />
        </label>
        <div className="flex flex-wrap gap-x-6 gap-y-2 sm:col-span-3">
          {check('prescriptionOnly', 'Prescription only')}
          {check('sellLooseUnits', 'Sell single units out of a pack')}
          {check('vatExempt', `${taxName()} exempt (most medicines are)`)}
        </div>
        <div className="flex items-center gap-2 sm:col-span-3">
          <button className={primaryBtn} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save and add stock'}</button>
          <button className={secondaryBtn} onClick={onCancel}>Cancel</button>
          <ErrorText error={error} />
        </div>
      </div>
    </Card>
  );
}

const EXAMPLE_ROWS: Record<string, string>[] = [
  { name: 'Amoxil 500mg', generic_name: 'Amoxicillin', strength: '500mg', dosage_form: 'Capsule', category: 'Antibiotic', manufacturer: 'Beecham',
    unit: 'capsule', pack_size: '100', pack_price: '5500', pack_cost: '4000', prescription_only: 'yes', sell_loose: 'yes', vat_exempt: 'yes',
    reorder_level_packs: '2', description: 'Penicillin antibiotic. Ask about penicillin allergy.', uses: 'Chest, ear, throat and urinary infections.',
    location: 'Central Warehouse', batch: 'AMX2401', expiry: '31/12/2027', packs: '10' },
  { name: 'Amoxil 500mg', location: 'Ikeja Branch', batch: 'AMX2401', expiry: '31/12/2027', packs: '2', loose_units: '30' },
  { sku: 'PX-0001', location: 'Lekki Branch', batch: 'EMZ9911', expiry: '2027-06-30', packs: '5' },
];
const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export const TEMPLATE = [
  STOCK_IMPORT_COLUMNS.map(([c]) => c).join(','),
  ...EXAMPLE_ROWS.map((r) => STOCK_IMPORT_COLUMNS.map(([c]) => csvCell(r[c] ?? '')).join(',')),
].join('\n');

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

const cell = (v: unknown): string =>
  v instanceof Date ? v.toISOString().slice(0, 10) : v === null || v === undefined ? '' : String(v).trim();

/** Rows of a CSV or Excel file as objects keyed by the header row. */
export async function readSpreadsheet(file: File): Promise<Record<string, string>[]> {
  let grid: unknown[][];
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser');
    grid = (await readSheet(file)) as unknown[][];
  } else {
    grid = (await file.text()).replace(/^\uFEFF/, '').split(/\r?\n/).map(splitCsv);
  }
  const rows = grid.map((r) => r.map(cell)).filter((r) => r.some((v) => v));
  const [header, ...body] = rows;
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? '']).filter(([h]) => h)));
}

/** Products and opening stock from a spreadsheet: check, show what will happen, then import. */
export function ImportStock({ onDone, onCancel }: { onDone: (message: string) => void; onCancel: () => void }) {
  const [rows, setRows] = useState<Record<string, string>[] | null>(null);
  const [name, setName] = useState('');
  const [check, setCheck] = useState<StockImportResultDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const read = async (file: File | undefined) => {
    setError(null); setCheck(null); setRows(null);
    if (!file) return;
    if (!/\.(csv|xlsx)$/i.test(file.name)) return setError('Choose a .xlsx or .csv file. Older .xls files: open them in Excel and save as .xlsx first.');
    setName(file.name);
    setBusy(true);
    try {
      const r = await readSpreadsheet(file);
      if (!r.length) throw new Error('The file has a header row but no rows under it');
      setRows(r);
      setCheck(await api.importStock({ rows: r, dryRun: true }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the file');
    } finally {
      setBusy(false);
    }
  };
  const run = async () => {
    if (!rows) return;
    setBusy(true);
    try {
      const r = await api.importStock({ rows, dryRun: false });
      if (!r.ok) { setCheck(r); setBusy(false); return; }
      onDone(`Imported ${name}: ${plural(r.newProducts, 'new product')} added and ${plural(r.stockLines, 'batch', 'batches')} received.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The import did not finish');
      setBusy(false);
    }
  };
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`;
  return (
    <Card title="Import products and stock from a spreadsheet">
      <div className="space-y-3 p-4 text-sm">
        <ol className="list-decimal space-y-1 pl-5 text-slate-600">
          <li><a href={template} download="pharmaplex-stock-template.csv" className="font-medium text-teal-700 underline">Download the template</a> and open it in Excel.</li>
          <li>One row per batch, per location. A new product needs its details on its first row only. An existing product only needs its SKU, barcode or name.</li>
          <li>Save as .xlsx or .csv and choose it below. Nothing changes until you press Import, and nothing is imported if any row has a problem.</li>
        </ol>
        <details className="rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
          <summary className="cursor-pointer font-medium">What each column means</summary>
          <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[10rem_1fr]">
            {STOCK_IMPORT_COLUMNS.map(([c, help]) => (
              <Fragment key={c}><dt className="font-mono text-xs">{c}</dt><dd className="text-xs text-slate-600">{help}</dd></Fragment>
            ))}
          </dl>
        </details>
        <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => read(e.target.files?.[0])} />
        {busy && <p className="text-slate-500">Checking…</p>}
        {check && (
          <div className={`space-y-2 rounded-lg p-3 ring-1 ${check.ok ? 'bg-emerald-50 ring-emerald-200' : 'bg-red-50 ring-red-200'}`}>
            <p className="font-medium">{plural(rows?.length ?? 0, 'row')} in {name}: {plural(check.newProducts, 'new product')}, {plural(check.existingProducts, 'existing product')}, {plural(check.stockLines, 'batch', 'batches')} to receive.</p>
            {check.units.map((u) => <p key={u.locationName} className="text-xs">{u.locationName}: {plural(u.lines, 'batch', 'batches')}, {naira(u.valueKobo)} at cost</p>)}
            {!check.ok && (
              <>
                <p className="font-medium text-red-800">Fix these rows in the file and choose it again. Nothing has been imported.</p>
                <ul className="max-h-60 space-y-0.5 overflow-y-auto text-xs text-red-800">
                  {check.errors.map((e, i) => <li key={i}>{e.row ? `Row ${e.row}: ` : ''}{e.message}</li>)}
                </ul>
              </>
            )}
          </div>
        )}
        <div className="flex items-center gap-2">
          <button className={primaryBtn} disabled={!check?.ok || busy} onClick={run}>{busy && check?.ok ? 'Importing…' : 'Import'}</button>
          <button className={secondaryBtn} onClick={onCancel}>Cancel</button>
          <ErrorText error={error} />
        </div>
      </div>
    </Card>
  );
}
