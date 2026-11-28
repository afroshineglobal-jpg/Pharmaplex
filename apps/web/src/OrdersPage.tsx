import { useEffect, useState } from 'react';
import type { PurchaseOrderSummaryDto, SessionUser } from '@pharmaplex/contracts';
import { api } from './api';
import { formatDate, naira } from './format';
import { go } from './router';
import { Card, Loading, PageTitle, primaryBtn, Progress, secondaryBtn, StatusBadge } from './ui';

const FILTERS = [
  ['', 'All'],
  ['DRAFT', 'Drafts'],
  ['OPEN', 'On the way'],
  ['RECEIVED', 'Received'],
  ['CANCELLED', 'Cancelled'],
] as const;

export function OrdersPage({ user, initialStatus, supplierId }: { user: SessionUser; initialStatus: string | null; supplierId: string | null }) {
  const [status, setStatus] = useState(initialStatus ?? '');
  const [rows, setRows] = useState<PurchaseOrderSummaryDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRows(null);
    api.orders({ status: status || undefined, supplierId: supplierId ?? undefined }).then(setRows).catch(() => setError('Could not load purchase orders.'));
  }, [status, supplierId]);

  const canBuy = user.role !== 'CASHIER';
  const total = (rows ?? []).reduce((t, r) => t + BigInt(r.totalKobo), 0n);

  return (
    <>
      <PageTitle
        title="Purchase orders"
        subtitle="Orders to suppliers, and the goods received against them"
        actions={canBuy && (
          <>
            <a href="#/reorder" className={secondaryBtn}>Reorder suggestions</a>
            <a href="#/orders/new" className={primaryBtn}>New order</a>
          </>
        )}
      />
      <div className="flex gap-1 overflow-x-auto rounded-full bg-white p-1 shadow-sm ring-1 ring-slate-200 sm:w-fit">
        {FILTERS.map(([value, label]) => (
          <button
            key={value}
            onClick={() => setStatus(value)}
            className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm ${status === value ? 'bg-teal-700 font-semibold text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      <Card title={rows ? `${rows.length} orders · ${naira(total)}` : undefined}>
        {!rows ? <Loading /> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((o) => (
              <li key={o.id}>
                <button onClick={() => go(`/orders/${o.id}`)} className="grid w-full gap-2 px-4 py-3 text-left text-sm hover:bg-slate-50 sm:grid-cols-[1fr_9rem_8rem] sm:items-center sm:gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{o.number}</span>
                      <StatusBadge status={o.status} />
                    </div>
                    <div className="text-slate-700">{o.supplierName}</div>
                    <div className="text-xs text-slate-500">
                      To {o.locationName} · {o.lineCount} products · created {formatDate(o.createdAt.slice(0, 10))}
                      {o.expectedDate && o.status !== 'RECEIVED' && o.status !== 'CANCELLED' ? ` · expected ${formatDate(o.expectedDate)}` : ''}
                    </div>
                  </div>
                  <div>
                    {(o.status === 'SENT' || o.status === 'PARTLY_RECEIVED' || o.status === 'RECEIVED') && (
                      <>
                        <Progress percent={o.receivedPercent} />
                        <div className="mt-1 text-xs text-slate-500">{o.receivedPercent}% received</div>
                      </>
                    )}
                  </div>
                  <div className="font-semibold sm:text-right">{naira(o.totalKobo)}</div>
                </button>
              </li>
            ))}
            {rows.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">No orders here.</li>}
          </ul>
        )}
      </Card>
    </>
  );
}
