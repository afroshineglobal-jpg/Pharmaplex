import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { CreateDiscountCodeRequest, DiscountCodeDto, SessionUser, TillProductDto } from '@pharmaplex/contracts';
import { api } from './api';
import { formatDate, naira } from './format';
import { Modal } from './Modal';
import { useLocations } from './StockPage';
import { Badge, Card, ErrorText, field, Loading, PageTitle, primaryBtn, secondaryBtn } from './ui';

const lagosToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });

export const describeCode = (c: Pick<DiscountCodeDto, 'kind' | 'percentBps' | 'amountKobo' | 'maxDiscountKobo' | 'minSpendKobo'>) =>
  `${c.kind === 'PERCENT' ? `${(c.percentBps ?? 0) / 100}% off` : `${naira(c.amountKobo ?? '0')} off`}`
  + `${c.maxDiscountKobo ? `, up to ${naira(c.maxDiscountKobo)}` : ''}`
  + `${BigInt(c.minSpendKobo) > 0n ? `, on ${naira(c.minSpendKobo)} or more` : ''}`;

function status(c: DiscountCodeDto): [string, 'green' | 'slate' | 'amber' | 'red' | 'blue'] {
  const today = lagosToday();
  if (!c.active) return ['Switched off', 'slate'];
  if (c.endsOn && c.endsOn < today) return ['Ended', 'slate'];
  if (c.startsOn && c.startsOn > today) return [`Starts ${formatDate(c.startsOn)}`, 'blue'];
  if (c.maxUses !== null && c.uses >= c.maxUses) return ['Used up', 'red'];
  return ['Live', 'green'];
}

export function DiscountCodesPage({ user }: { user: SessionUser }) {
  const [rows, setRows] = useState<DiscountCodeDto[] | null>(null);
  const [mode, setMode] = useState<'none' | 'new' | 'csv'>('none');
  const [qr, setQr] = useState<DiscountCodeDto[] | null>(null);
  const load = () => api.discountCodes().then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  const owner = user.role === 'OWNER';
  const toggle = async (c: DiscountCodeDto) => { await api.updateDiscountCode(c.id, { active: !c.active }); load(); };
  const live = (rows ?? []).filter((c) => status(c)[0] === 'Live');

  return (
    <>
      <PageTitle
        title="Discount codes"
        subtitle="Typed at the till, or scanned from the QR code you print or share"
        actions={owner ? (
          <>
            <button className={primaryBtn} onClick={() => setMode('new')}>New code</button>
            <button className={secondaryBtn} onClick={() => setMode('csv')}>Upload CSV</button>
            {live.length > 0 && <button className={secondaryBtn} onClick={() => setQr(live)}>Print live QR codes</button>}
          </>
        ) : undefined}
      />
      {mode === 'new' && <NewCode onDone={(ok) => { setMode('none'); if (ok) load(); }} />}
      {mode === 'csv' && <CsvUpload onDone={(ok) => { setMode('none'); if (ok) load(); }} />}
      <Card>
        {!rows ? <Loading /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-4 py-2">Code</th><th className="px-4 py-2">Discount</th><th className="px-4 py-2">Dates</th><th className="px-4 py-2 text-right">Used</th><th className="px-4 py-2">Status</th><th className="px-4 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((c) => {
                  const [label, tone] = status(c);
                  return (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5"><div className="font-mono font-semibold">{c.code}</div><div className="text-xs text-slate-500">{c.description}</div></td>
                      <td className="px-4 py-2.5">
                        {describeCode(c)}
                        <div className="text-xs text-slate-500">
                          {c.productIds.length ? `${c.productIds.length} products` : 'Whole basket'} · {c.locationIds.length ? `${c.locationIds.length} branch${c.locationIds.length > 1 ? 'es' : ''}` : 'All branches'}
                          {c.maxUsesPerCustomer ? ` · ${c.maxUsesPerCustomer} per customer` : ''}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-600">{c.startsOn ? formatDate(c.startsOn) : 'Now'} – {c.endsOn ? formatDate(c.endsOn) : 'no end'}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{c.uses}{c.maxUses !== null ? ` / ${c.maxUses}` : ''}<div className="text-xs text-slate-500">{naira(c.discountGivenKobo)}</div></td>
                      <td className="px-4 py-2.5"><Badge tone={tone}>{label}</Badge>{c.limited && <div className="mt-0.5 text-[11px] text-slate-500">needs internet</div>}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <button className="text-teal-700 hover:underline" onClick={() => setQr([c])}>QR</button>
                        {owner && <button className="ml-3 text-slate-600 hover:underline" onClick={() => toggle(c)}>{c.active ? 'Switch off' : 'Switch on'}</button>}
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-slate-500">No codes yet.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-slate-500">
        A code with a use limit is checked by the server, so the till needs the internet to accept it. Codes without limits work offline too.
      </p>
      {qr && <QrSheet codes={qr} tenantName={user.tenant.name} onClose={() => setQr(null)} />}
    </>
  );
}

function NewCode({ onDone }: { onDone: (ok: boolean) => void }) {
  const locations = useLocations().filter((l) => l.kind === 'BRANCH');
  const [products, setProducts] = useState<TillProductDto[]>([]);
  const [f, setF] = useState({ code: '', description: '', kind: 'PERCENT' as 'PERCENT' | 'FIXED', value: '', cap: '', minSpend: '', startsOn: '', endsOn: '', maxUses: '', perCustomer: '' });
  const [locationIds, setLocationIds] = useState<string[]>([]);
  const [productIds, setProductIds] = useState<string[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (locations[0]) api.tillProducts(locations[0].id).then(setProducts).catch(() => setProducts([])); }, [locations.length]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const kobo = (n: string) => (n.trim() ? String(Math.round(Number(n) * 100)) : null);
  const save = async () => {
    setError(null);
    const body: CreateDiscountCodeRequest = {
      code: f.code, description: f.description, kind: f.kind,
      percentBps: f.kind === 'PERCENT' ? Math.round(Number(f.value) * 100) || null : null,
      amountKobo: f.kind === 'FIXED' ? kobo(f.value) : null,
      maxDiscountKobo: f.kind === 'PERCENT' ? kobo(f.cap) : null,
      minSpendKobo: kobo(f.minSpend) ?? '0', startsOn: f.startsOn || null, endsOn: f.endsOn || null,
      maxUses: f.maxUses ? Number(f.maxUses) : null, maxUsesPerCustomer: f.perCustomer ? Number(f.perCustomer) : null,
      locationIds, productIds,
    };
    try { await api.createDiscountCode(body); onDone(true); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save the code'); }
  };
  const q = productSearch.trim().toLowerCase();
  const matches = q ? products.filter((p) => p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)).slice(0, 12) : [];
  return (
    <Card title="New discount code">
      <div className="grid gap-3 p-4 sm:grid-cols-3">
        <label className="text-sm font-medium">Code<input className={`${field} font-mono uppercase`} value={f.code} onChange={set('code')} placeholder="SAVE10" maxLength={32} /></label>
        <label className="text-sm font-medium sm:col-span-2">Description (shown at the till)<input className={field} value={f.description} onChange={set('description')} maxLength={120} /></label>
        <label className="text-sm font-medium">Type
          <select className={field} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'PERCENT' | 'FIXED' })}>
            <option value="PERCENT">Percent off</option><option value="FIXED">Naira off</option>
          </select>
        </label>
        <label className="text-sm font-medium">{f.kind === 'PERCENT' ? 'Percent off' : 'Naira off (₦)'}<input className={field} inputMode="decimal" value={f.value} onChange={set('value')} placeholder={f.kind === 'PERCENT' ? '10' : '500'} /></label>
        {f.kind === 'PERCENT' && <label className="text-sm font-medium">Most off one sale (₦, optional)<input className={field} inputMode="decimal" value={f.cap} onChange={set('cap')} /></label>}
        <label className="text-sm font-medium">Minimum spend (₦, optional)<input className={field} inputMode="decimal" value={f.minSpend} onChange={set('minSpend')} /></label>
        <label className="text-sm font-medium">Starts (optional)<input type="date" className={field} value={f.startsOn} onChange={set('startsOn')} /></label>
        <label className="text-sm font-medium">Ends (optional)<input type="date" className={field} value={f.endsOn} onChange={set('endsOn')} /></label>
        <label className="text-sm font-medium">Total uses (optional)<input className={field} inputMode="numeric" value={f.maxUses} onChange={set('maxUses')} /></label>
        <label className="text-sm font-medium">Uses per customer (optional)<input className={field} inputMode="numeric" value={f.perCustomer} onChange={set('perCustomer')} /></label>
        <fieldset className="text-sm sm:col-span-3">
          <legend className="font-medium">Branches (none ticked: all)</legend>
          <div className="mt-1 flex flex-wrap gap-3">
            {locations.map((l) => (
              <label key={l.id} className="flex items-center gap-1.5">
                <input type="checkbox" checked={locationIds.includes(l.id)} onChange={(e) => setLocationIds((x) => (e.target.checked ? [...x, l.id] : x.filter((y) => y !== l.id)))} />{l.name}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="text-sm sm:col-span-3">
          <div className="font-medium">Products (none chosen: the whole basket)</div>
          <div className="mt-1 flex flex-wrap gap-1">
            {productIds.map((id) => (
              <button key={id} onClick={() => setProductIds((x) => x.filter((y) => y !== id))} className="rounded-full bg-teal-50 px-2 py-0.5 text-xs text-teal-800 ring-1 ring-teal-200">
                {products.find((p) => p.productId === id)?.name ?? 'Product'} ×
              </button>
            ))}
          </div>
          <input className={field} placeholder="Find a product or category to add" value={productSearch} onChange={(e) => setProductSearch(e.target.value)} />
          {matches.length > 0 && (
            <ul className="mt-1 max-h-40 overflow-y-auto rounded-md ring-1 ring-slate-200">
              {matches.map((p) => (
                <li key={p.productId}>
                  <button className="w-full px-3 py-1.5 text-left text-sm hover:bg-slate-50" onClick={() => { setProductIds((x) => [...new Set([...x, p.productId])]); setProductSearch(''); }}>
                    {p.name} <span className="text-xs text-slate-500">· {p.category}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex items-center gap-2 sm:col-span-3">
          <button className={primaryBtn} onClick={save}>Save code</button>
          <button className={secondaryBtn} onClick={() => onDone(false)}>Cancel</button>
          <ErrorText error={error} />
        </div>
      </div>
    </Card>
  );
}

const CSV_TEMPLATE = 'code,description,type,value,max_discount,min_spend,starts,ends,max_uses,max_uses_per_customer\n'
  + 'SAVE10,10% off everything,percent,10,2000,,,,,1\n'
  + 'SAVE500,N500 off N5000,naira,500,,5000,2026-12-01,2026-12-31,,\n';

/** Split one CSV line, allowing "quoted, values". */
function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((v) => v.trim());
}

/** Read a codes CSV into requests, or the first problem found with its row number. */
export function parseCodesCsv(text: string): { codes: CreateDiscountCodeRequest[] } | { problem: string } {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { problem: 'The file has no codes under the header row' };
  const header = splitCsv(lines[0]!.toLowerCase());
  const col = (name: string) => header.indexOf(name);
  for (const need of ['code', 'type', 'value']) if (col(need) < 0) return { problem: `The header row needs a "${need}" column` };
  const naira = (v: string) => (v ? String(Math.round(Number(v.replace(/[₦,]/g, '')) * 100)) : null);
  const codes: CreateDiscountCodeRequest[] = [];
  for (const [i, line] of lines.slice(1).entries()) {
    const v = splitCsv(line);
    const get = (name: string) => (col(name) >= 0 ? v[col(name)] ?? '' : '');
    const type = get('type').toLowerCase();
    const kind = type.startsWith('percent') || type === '%' ? 'PERCENT' : type.startsWith('naira') || type.startsWith('fixed') || type === '₦' ? 'FIXED' : null;
    if (!kind) return { problem: `Row ${i + 2}: type must be "percent" or "naira"` };
    const value = Number(get('value').replace(/[₦,%]/g, ''));
    if (!(value > 0)) return { problem: `Row ${i + 2}: value must be a number above zero` };
    for (const d of ['starts', 'ends']) if (get(d) && !/^\d{4}-\d{2}-\d{2}$/.test(get(d))) return { problem: `Row ${i + 2}: write ${d} as YYYY-MM-DD` };
    codes.push({
      code: get('code'), description: get('description'), kind,
      percentBps: kind === 'PERCENT' ? Math.round(value * 100) : null,
      amountKobo: kind === 'FIXED' ? String(Math.round(value * 100)) : null,
      maxDiscountKobo: kind === 'PERCENT' ? naira(get('max_discount')) : null,
      minSpendKobo: naira(get('min_spend')) ?? '0', startsOn: get('starts') || null, endsOn: get('ends') || null,
      maxUses: get('max_uses') ? Number(get('max_uses')) : null, maxUsesPerCustomer: get('max_uses_per_customer') ? Number(get('max_uses_per_customer')) : null,
    });
  }
  return { codes };
}

function CsvUpload({ onDone }: { onDone: (ok: boolean) => void }) {
  const [codes, setCodes] = useState<CreateDiscountCodeRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const read = async (file: File | undefined) => {
    setError(null); setCodes(null);
    if (!file) return;
    const r = parseCodesCsv(await file.text());
    if ('problem' in r) setError(r.problem); else setCodes(r.codes);
  };
  const upload = async () => {
    if (!codes) return;
    setBusy(true);
    try { await api.bulkDiscountCodes({ codes }); onDone(true); } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed'); setBusy(false); }
  };
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`;
  return (
    <Card title="Upload discount codes from a CSV file">
      <div className="space-y-3 p-4 text-sm">
        <p className="text-slate-600">
          Columns: code, description, type (percent or naira), value, max_discount, min_spend, starts, ends (YYYY-MM-DD), max_uses, max_uses_per_customer.
          Money is in naira. <a href={template} download="discount-codes-template.csv" className="text-teal-700 underline">Download a template</a>.
        </p>
        <input type="file" accept=".csv,text/csv" onChange={(e) => read(e.target.files?.[0])} />
        {codes && (
          <div className="max-h-56 overflow-y-auto rounded-md ring-1 ring-slate-200">
            <table className="w-full text-xs">
              <tbody className="divide-y divide-slate-100">
                {codes.map((c, i) => (
                  <tr key={i}><td className="px-3 py-1 font-mono">{c.code.toUpperCase()}</td><td className="px-3 py-1">{describeCode({ kind: c.kind, percentBps: c.percentBps ?? null, amountKobo: c.amountKobo ?? null, maxDiscountKobo: c.maxDiscountKobo ?? null, minSpendKobo: c.minSpendKobo ?? '0' })}</td><td className="px-3 py-1 text-slate-500">{c.description}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center gap-2">
          <button className={primaryBtn} disabled={!codes || busy} onClick={upload}>{busy ? 'Uploading…' : codes ? `Add ${codes.length} codes` : 'Add codes'}</button>
          <button className={secondaryBtn} onClick={() => onDone(false)}>Cancel</button>
          <ErrorText error={error} />
        </div>
      </div>
    </Card>
  );
}

/** Printable QR codes: one card per code, for posters, flyers and receipts. Scanning one types the code at the till. */
function QrSheet({ codes, tenantName, onClose }: { codes: DiscountCodeDto[]; tenantName: string; onClose: () => void }) {
  const [images, setImages] = useState<Record<string, string>>({});
  useEffect(() => {
    Promise.all(codes.map(async (c) => [c.code, await QRCode.toDataURL(c.code, { width: 480, margin: 1, errorCorrectionLevel: 'M' })] as const))
      .then((pairs) => setImages(Object.fromEntries(pairs)));
  }, [codes]);
  return (
    <Modal title={codes.length === 1 ? `QR code for ${codes[0]!.code}` : 'QR codes'} onClose={onClose}>
      <style>{'@media print { body * { visibility: hidden; } .qr-sheet, .qr-sheet * { visibility: visible; } .qr-sheet { position: absolute; left: 0; top: 0; width: 100%; } }'}</style>
      <div className="qr-sheet grid grid-cols-1 gap-4 p-5 print:grid-cols-2">
        {codes.map((c) => (
          <div key={c.code} className="break-inside-avoid rounded-xl p-4 text-center ring-1 ring-slate-300">
            <div className="text-sm font-semibold">{tenantName}</div>
            {images[c.code] ? <img src={images[c.code]} alt={`QR code for ${c.code}`} className="mx-auto my-2 h-48 w-48" /> : <div className="mx-auto my-2 h-48 w-48 animate-pulse rounded bg-slate-100" />}
            <div className="font-mono text-xl font-black tracking-wider">{c.code}</div>
            <div className="text-sm">{c.description || describeCode(c)}</div>
            {c.endsOn && <div className="text-xs text-slate-500">Until {formatDate(c.endsOn)}</div>}
            {images[c.code] && <a href={images[c.code]} download={`${c.code}.png`} className="mt-2 inline-block text-xs text-teal-700 underline print:hidden">Save image to share</a>}
          </div>
        ))}
      </div>
      <div className="px-5 pb-5 print:hidden"><button className={`${primaryBtn} w-full`} onClick={() => window.print()}>Print</button></div>
    </Modal>
  );
}
