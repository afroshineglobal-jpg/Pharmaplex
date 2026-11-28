import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { PurchaseOrderDto, SessionUser } from '@pharmaplex/contracts';
import { api, ApiError } from './api';
import { formatDate, formatDateTime, naira, packOf } from './format';
import { Card, ErrorText, field, Loading, PageTitle, primaryBtn, Progress, secondaryBtn, StatusBadge } from './ui';
import { ShelfChip } from './ui';

interface ReceiveRow {
  key: number;
  lineId: string;
  batchNumber: string;
  expiryDate: string;
  packs: string;
}

export function OrderPage({ user, orderId }: { user: SessionUser; orderId: string }) {
  const [order, setOrder] = useState<PurchaseOrderDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.order(orderId).then(setOrder).catch(() => setError('Could not load this order.'));
  }, [orderId]);
  useEffect(load, [load]);

  if (!order) return error ? <ErrorText error={error} /> : <Loading />;
  const o = order;
  const canAct = user.role !== 'CASHIER' && (user.role === 'OWNER' || user.locationId === o.locationId);
  const open = o.status === 'SENT' || o.status === 'PARTLY_RECEIVED';

  async function act(fn: () => Promise<PurchaseOrderDto>, message: string) {
    setBusy(true);
    setError(null);
    try {
      setOrder(await fn());
      setNotice(message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="print:hidden"><a href="#/orders" className="text-sm text-teal-700">← Purchase orders</a></div>
      <PageTitle
        title={`Purchase order ${o.number}`}
        subtitle={`${o.supplier.name} → ${o.locationName}`}
        actions={
          <>
            <button className={secondaryBtn} onClick={() => window.print()}>Print or save as PDF</button>
            {canAct && o.status === 'DRAFT' && (
              <button className={primaryBtn} disabled={busy} onClick={() => act(() => api.sendOrder(o.id), `${o.number} is marked as sent to ${o.supplier.name}.`)}>
                Mark as sent
              </button>
            )}
            {canAct && open && !receiving && <button className={primaryBtn} onClick={() => setReceiving(true)}>Receive goods</button>}
            {canAct && (o.status === 'DRAFT' || o.status === 'SENT') && (
              <button className={`${secondaryBtn} text-red-700`} disabled={busy} onClick={() => act(() => api.cancelOrder(o.id), `${o.number} was cancelled.`)}>
                Cancel order
              </button>
            )}
          </>
        }
      />

      {notice && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800 print:hidden" role="status">{notice}</p>}
      <ErrorText error={error} />

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <div className="mb-1 flex items-center justify-between"><span className="text-slate-500">Status</span><StatusBadge status={o.status} /></div>
          {o.status !== 'DRAFT' && o.status !== 'CANCELLED' && <><Progress percent={o.receivedPercent} /><div className="mt-1 text-xs text-slate-500">{o.receivedPercent}% received</div></>}
          <div className="mt-2 text-xs text-slate-500">
            Created {formatDateTime(o.createdAt)} by {o.createdByName}
            {o.sentAt && <> · sent {formatDateTime(o.sentAt)}</>}
            {o.expectedDate && <> · expected {formatDate(o.expectedDate)}</>}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <div className="text-slate-500">Supplier</div>
          <div className="font-semibold">{o.supplier.name}</div>
          <div className="text-xs text-slate-500">
            {[o.supplier.contactName, o.supplier.phone, o.supplier.email].filter(Boolean).join(' · ')}
          </div>
          <div className="text-xs text-slate-500">{o.supplier.address ?? o.supplier.city} · pay within {o.supplier.paymentTermsDays} days</div>
        </div>
        <div className="rounded-xl bg-gradient-to-br from-teal-600 to-emerald-500 p-4 text-sm text-white shadow-sm">
          <div className="text-teal-50">Order total</div>
          <div className="text-2xl font-bold">{naira(o.totalKobo)}</div>
          <div className="text-xs text-teal-50">Deliver to {o.locationName}, {o.locationCity}</div>
        </div>
      </section>

      {receiving && (
        <ReceiveForm
          order={o}
          onCancel={() => setReceiving(false)}
          onDone={(updated, packs) => {
            setOrder(updated);
            setReceiving(false);
            setNotice(`Received ${packs} packs. The stock is now on hand at ${o.locationName}.`);
          }}
        />
      )}

      <Card title="Products">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Product</th>
                <th className="px-4 py-2 text-right font-medium">Ordered</th>
                <th className="px-4 py-2 text-right font-medium">Received</th>
                <th className="px-4 py-2 text-right font-medium">Pack cost</th>
                <th className="px-4 py-2 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {o.lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2">
                    <a href={`#/stock/${l.productId}`} className="font-medium hover:text-teal-700">{l.name}</a>
                    <div className="text-xs text-slate-500">{l.sku} · {packOf(l.packSize, l.unitName)}{l.shelfCode && <> · <ShelfChip code={l.shelfCode} /></>}</div>
                  </td>
                  <td className="px-4 py-2 text-right">{l.orderedPacks} packs</td>
                  <td className={`px-4 py-2 text-right ${l.receivedPacks >= l.orderedPacks ? 'text-emerald-700' : l.receivedPacks > 0 ? 'text-amber-700' : 'text-slate-400'}`}>
                    {l.receivedPacks}
                  </td>
                  <td className="px-4 py-2 text-right">{naira(l.packCostKobo)}</td>
                  <td className="px-4 py-2 text-right font-medium">{naira(l.lineTotalKobo)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 font-semibold">
                <td className="px-4 py-2" colSpan={4}>Total</td>
                <td className="px-4 py-2 text-right">{naira(o.totalKobo)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {o.note && <p className="border-t border-slate-100 px-4 py-3 text-sm text-slate-600">Note: {o.note}</p>}
      </Card>

      {o.receipts.length > 0 && (
        <Card title="Goods received">
          <ul className="divide-y divide-slate-100">
            {o.receipts.map((r) => (
              <li key={r.id} className="px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{r.number}</span>
                  <span className="text-xs text-slate-500">
                    {formatDateTime(r.createdAt)} · {r.receivedByName}{r.supplierInvoice ? ` · invoice ${r.supplierInvoice}` : ''}
                  </span>
                </div>
                <ul className="mt-1 space-y-0.5">
                  {r.lines.map((l, i) => (
                    <li key={i} className="flex flex-wrap gap-x-2 text-slate-600">
                      <span>{l.productName}</span>
                      <a href={`#/batch/${l.batchId}`} className="font-mono text-teal-700 hover:underline">{l.batchNumber}</a>
                      <span>· {l.packs} packs · expires {formatDate(l.expiryDate)}</span>
                    </li>
                  ))}
                </ul>
                {r.note && <p className="mt-1 text-xs text-slate-500">{r.note}</p>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function ReceiveForm({ order, onCancel, onDone }: { order: PurchaseOrderDto; onCancel: () => void; onDone: (o: PurchaseOrderDto, packs: number) => void }) {
  const outstanding = order.lines.filter((l) => l.receivedPacks < l.orderedPacks);
  let next = 0;
  const [rows, setRows] = useState<ReceiveRow[]>(() =>
    outstanding.map((l) => ({ key: next++, lineId: l.id, batchNumber: '', expiryDate: '', packs: String(l.orderedPacks - l.receivedPacks) })),
  );
  const [invoice, setInvoice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lineById = new Map(order.lines.map((l) => [l.id, l]));

  const update = (key: number, patch: Partial<ReceiveRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const addBatch = (lineId: string) => setRows((rs) => {
    const at = rs.map((r) => r.lineId).lastIndexOf(lineId);
    const copy = [...rs];
    copy.splice(at + 1, 0, { key: Math.max(...rs.map((r) => r.key)) + 1, lineId, batchNumber: '', expiryDate: '', packs: '' });
    return copy;
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const filled = rows.filter((r) => r.batchNumber.trim() && r.expiryDate && Number(r.packs) > 0);
    if (!filled.length) return setError('Enter the batch number, expiry and packs for at least one product.');
    setBusy(true);
    setError(null);
    try {
      const updated = await api.receiveGoods(order.id, {
        supplierInvoice: invoice || undefined,
        lines: filled.map((r) => ({ lineId: r.lineId, batchNumber: r.batchNumber, expiryDate: r.expiryDate, packs: Number(r.packs) })),
      });
      onDone(updated, filled.reduce((t, r) => t + Number(r.packs), 0));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not record the delivery.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Receive goods">
      <form onSubmit={submit} className="space-y-3 p-4">
        <p className="text-sm text-slate-600">
          Copy the batch number and expiry date from each carton. Leave a row's batch empty if it did not arrive. Use “Another batch” when one product came in two batches.
        </p>
        <label className="block text-sm font-medium sm:w-64">
          Supplier invoice or delivery note
          <input className={field} value={invoice} onChange={(e) => setInvoice(e.target.value)} placeholder="Optional" />
        </label>
        <div className="space-y-2">
          {rows.map((r, i) => {
            const line = lineById.get(r.lineId)!;
            const first = i === 0 || rows[i - 1]!.lineId !== r.lineId;
            return (
              <div key={r.key} className={`grid gap-2 rounded-lg p-3 sm:grid-cols-[1.4fr_1fr_1fr_6rem] sm:items-end ${first ? 'bg-slate-50' : 'bg-slate-50/60'}`}>
                <div className="text-sm">
                  {first ? (
                    <>
                      <div className="font-medium">{line.name} {line.shelfCode && <span className="ml-1 align-middle text-xs font-normal">put away on <ShelfChip code={line.shelfCode} /></span>}</div>
                      <div className="text-xs text-slate-500">
                        {line.orderedPacks - line.receivedPacks} of {line.orderedPacks} packs to come ·{' '}
                        <button type="button" className="text-teal-700 hover:underline" onClick={() => addBatch(r.lineId)}>Another batch</button>
                      </div>
                    </>
                  ) : <div className="text-xs text-slate-500">… another batch of {line.name}</div>}
                </div>
                <label className="text-xs font-medium text-slate-600">Batch number
                  <input className={field} value={r.batchNumber} onChange={(e) => update(r.key, { batchNumber: e.target.value })} />
                </label>
                <label className="text-xs font-medium text-slate-600">Expiry date
                  <input className={field} type="date" value={r.expiryDate} onChange={(e) => update(r.key, { expiryDate: e.target.value })} />
                </label>
                <label className="text-xs font-medium text-slate-600">Packs
                  <input className={field} type="number" min={1} value={r.packs} onChange={(e) => update(r.key, { packs: e.target.value })} />
                </label>
              </div>
            );
          })}
        </div>
        <ErrorText error={error} />
        <div className="flex gap-2">
          <button className={primaryBtn} disabled={busy}>{busy ? 'Saving…' : 'Record delivery'}</button>
          <button type="button" className={secondaryBtn} onClick={onCancel}>Close</button>
        </div>
      </form>
    </Card>
  );
}
