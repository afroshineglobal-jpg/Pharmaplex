import { useEffect, useState } from 'react';
import type { SaleDto, SaleSummaryDto, SessionUser } from '@pharmaplex/contracts';
import { api, useLiveEvents } from './api';
import { displayPhone } from '@pharmaplex/domain';
import { formatDate, formatDateTime, methodLabel, naira, packs, taxLabel } from './format';
import { go } from './router';
import { useLocations } from './StockPage';
import { Badge, Card, field, Loading, PageTitle, secondaryBtn } from './ui';

const TONE = { CASH: 'blue', TRANSFER: 'amber', CARD: 'teal', MOBILE_MONEY: 'violet', INSURANCE: 'slate' } as const;
const lagosToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });

export function SalesPage({ user, initialLocation }: { user: SessionUser; initialLocation: string | null }) {
  const locations = useLocations().filter((l) => l.kind === 'BRANCH');
  const [locationId, setLocationId] = useState(initialLocation ?? (user.role === 'OWNER' ? '' : user.locationId ?? ''));
  const [date, setDate] = useState(lagosToday());
  const [rows, setRows] = useState<SaleSummaryDto[] | null>(null);

  const load = () => api.sales({ locationId: locationId || undefined, date }).then(setRows).catch(() => setRows([]));
  useEffect(() => { setRows(null); load(); }, [locationId, date]);
  useLiveEvents((e) => { if (e.type === 'sale.created' && date === lagosToday()) load(); });

  const total = (rows ?? []).reduce((t, r) => t + BigInt(r.totalKobo), 0n);

  return (
    <>
      <PageTitle title="Sales" subtitle="Every sale, with the batches it came from" />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium">Branch
          <select className={field} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">All branches</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">Day
          <input className={field} type="date" value={date} max={lagosToday()} onChange={(e) => setDate(e.target.value || lagosToday())} />
        </label>
      </div>
      <Card title={rows ? `${rows.length} sales on ${formatDate(date)} · ${naira(total)}` : undefined}>
        {!rows ? <Loading /> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((s) => (
              <li key={s.id}>
                <button onClick={() => go(`/sales/${s.id}`)} className="grid w-full grid-cols-[1fr_auto] items-center gap-x-3 px-4 py-3 text-left text-sm hover:bg-slate-50">
                  <span className="font-medium">{s.number} <span className="font-normal text-slate-500">· {s.locationName}</span></span>
                  <span className="font-semibold">{naira(s.totalKobo)}</span>
                  <span className="text-xs text-slate-500">{formatDateTime(s.soldAt)} · {s.cashierName} · {s.itemCount} {s.itemCount === 1 ? 'line' : 'lines'}{s.source === 'IMPORT' ? ' · imported' : ''}</span>
                  <span className="flex justify-end gap-1">{s.madeOffline && <Badge tone="violet">Sold offline</Badge>}{s.methods.map((m) => <Badge key={m} tone={TONE[m]}>{methodLabel(m)}</Badge>)}</span>
                </button>
              </li>
            ))}
            {rows.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">No sales on this day.</li>}
          </ul>
        )}
      </Card>
    </>
  );
}

export function SalePage({ saleId }: { saleId: string }) {
  const [sale, setSale] = useState<SaleDto | null>(null);
  useEffect(() => { api.sale(saleId).then(setSale).catch(() => setSale(null)); }, [saleId]);
  if (!sale) return <Loading />;
  const s = sale;
  return (
    <>
      <div className="print:hidden"><a href="#/sales" className="text-sm text-teal-700">← Sales</a></div>
      <PageTitle
        title={`Sale ${s.number}`}
        subtitle={`${s.locationName} · ${formatDateTime(s.soldAt)} · ${s.cashierName}`}
        actions={<button className={secondaryBtn} onClick={() => window.print()}>Print receipt</button>}
      />
      {s.customer && (
        <p className="text-sm">Customer: <a href={`#/customers/${s.customer.id}`} className="font-medium text-teal-700 hover:underline">{s.customer.fullName}</a> <span className="text-slate-500">· {displayPhone(s.customer.phone)}{s.pointsEarned ? ` · earned ${s.pointsEarned} points` : ''}</span></p>
      )}
      {s.madeOffline && <p className="rounded-md bg-violet-50 px-3 py-2 text-sm text-violet-800 print:hidden">Rung up while the till was offline, and sent when it reconnected.</p>}
      {s.source === 'IMPORT' && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">Imported from the earlier system, so there is no batch detail for this sale.</p>}
      <Card>
        <ul className="divide-y divide-slate-100">
          {s.lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-3 px-4 py-3 text-sm">
              <div>
                <a href={`#/stock/${l.productId}`} className="font-medium hover:text-teal-700">{l.productName}</a>
                <div className="text-xs text-slate-500">
                  {l.prescriptionId && <Badge tone="red">℞ prescription on file</Badge>}
                  {l.prescriptionBypassed && <Badge tone="amber">⚠ prescription bypassed by {s.cashierName}{l.bypassReason ? `: ${l.bypassReason}` : ''}</Badge>}{' '}
                  {packs(l.quantity, l.packSize, l.unitName)}
                  {l.batchId && <> · batch <a href={`#/batch/${l.batchId}`} className="font-mono text-teal-700 hover:underline">{l.batchNumber}</a>, expires {formatDate(l.expiryDate!)}</>}
                </div>
              </div>
              <div className="text-right font-medium">{naira((BigInt(l.amountKobo) + BigInt(l.discountKobo) + BigInt(l.vatKobo)).toString())}</div>
            </li>
          ))}
        </ul>
        <dl className="space-y-1 border-t border-slate-200 px-4 py-3 text-sm">
          {BigInt(s.discountKobo) > 0n && <div className="flex justify-between text-fuchsia-700"><dt>Code {s.discountCode}</dt><dd>−{naira(s.discountKobo)}</dd></div>}
          {BigInt(s.pointsKobo) > 0n && <div className="flex justify-between text-teal-700"><dt>{s.pointsRedeemed} points</dt><dd>−{naira(s.pointsKobo)}</dd></div>}
          <div className="flex justify-between"><dt className="text-slate-500">Subtotal</dt><dd>{naira(s.subtotalKobo)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-500">{taxLabel()}</dt><dd>{naira(s.vatKobo)}</dd></div>
          <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd>{naira(s.totalKobo)}</dd></div>
          {s.payments.map((p, i) => (
            <div key={i} className="flex justify-between text-slate-600"><dt>Paid by {methodLabel(p.method).toLowerCase()}{p.reference ? ` (${p.reference})` : ''}</dt><dd>{naira(p.amountKobo)}</dd></div>
          ))}
          {BigInt(s.changeKobo) > 0n && <div className="flex justify-between text-slate-600"><dt>Change</dt><dd>{naira(s.changeKobo)}</dd></div>}
        </dl>
      </Card>
    </>
  );
}
