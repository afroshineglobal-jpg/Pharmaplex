import { useEffect, useState } from 'react';
import type { BatchHistoryDto } from '@pharmaplex/contracts';
import { api } from './api';
import { formatDateTime } from './format';
import { Badge, Card, ExpiryBadge, Loading } from './ui';

const KIND: Record<BatchHistoryDto['movements'][number]['kind'], [string, 'green' | 'amber' | 'slate' | 'red']> = {
  RECEIPT: ['Received', 'green'],
  TRANSFER_IN: ['Transfer in', 'green'],
  TRANSFER_OUT: ['Transfer out', 'slate'],
  ADJUSTMENT: ['Adjustment', 'amber'],
  SALE: ['Sale', 'slate'],
  ONLINE_SALE: ['Online order', 'slate'],
};

export function BatchPage({ batchId }: { batchId: string }) {
  const [data, setData] = useState<BatchHistoryDto | null>(null);
  useEffect(() => {
    api.batchHistory(batchId).then(setData).catch(() => setData(null));
  }, [batchId]);
  if (!data) return <Loading />;

  return (
    <>
      <div>
        <button onClick={() => history.back()} className="text-sm text-teal-700">← Back</button>
        <h1 className="mt-1 text-xl font-semibold">Batch <span className="font-mono">{data.batchNumber}</span></h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-slate-500">{data.productName} <ExpiryBadge date={data.expiryDate} /></p>
      </div>
      <Card title="Full history">
        <ol className="divide-y divide-slate-100">
          {data.movements.map((m) => {
            const [label, tone] = KIND[m.kind];
            return (
              <li key={m.id} className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[9rem_8rem_1fr_auto] sm:items-center sm:gap-4">
                <span className="text-slate-500">{formatDateTime(m.createdAt)}</span>
                <span><Badge tone={tone}>{label}</Badge></span>
                <span>
                  {m.locationName}
                  <span className="text-slate-500"> · {m.userName}{m.reason ? ` · ${m.reason.replaceAll('_', ' ').toLowerCase()}` : ''}{m.note ? ` · ${m.note}` : ''}</span>
                </span>
                <span className={`font-medium sm:text-right ${m.quantity < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                  {m.quantity > 0 ? '+' : ''}{m.quantity} {data.unitName}s
                </span>
              </li>
            );
          })}
        </ol>
      </Card>
    </>
  );
}
