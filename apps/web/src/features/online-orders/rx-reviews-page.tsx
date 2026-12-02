import type { RxQueueItem } from '@pharmaplex/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Skeleton } from '@pharmaplex/ui';
import { useEffect, useState } from 'react';
import { SaveError } from '../settings/parts';
import { prescriptionUrl, useDecide, useRxQueue } from './use-online-orders';

/** Online selling → Prescription reviews: the pharmacist checks prescriptions on online orders. */
export function RxReviewsPage() {
  const queue = useRxQueue();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Prescription reviews</h1>
        <p className="text-sm text-muted-foreground">
          “Before dispatch” orders wait for you. “After dispatch” ones have gone (semi-strict or bypass mode): check
          them and follow up if something is wrong. Controlled drugs always come here first.
        </p>
      </div>
      {queue.isPending ? (
        <Skeleton className="h-60 w-full" />
      ) : !queue.data?.length ? (
        <p className="text-sm text-muted-foreground">Nothing to review.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {queue.data.map((r) => (
            <ReviewCard key={r.reviewId} item={r} />
          ))}
        </div>
      )}
    </div>
  );
}

function ReviewCard({ item: r }: { item: RxQueueItem }) {
  const decide = useDecide();
  const [note, setNote] = useState('');
  const [file, setFile] = useState<{ url: string; mime: string } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  useEffect(() => {
    if (!r.uploadId) return;
    let url: string | null = null;
    prescriptionUrl(r.uploadId)
      .then((f) => {
        url = f.url;
        setFile(f);
      })
      .catch((e: Error) => setFileError(e.message));
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [r.uploadId]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {r.packs} × {r.product}
          <Badge variant={r.timing === 'BEFORE_DISPATCH' ? 'default' : 'secondary'}>
            {r.timing === 'BEFORE_DISPATCH' ? 'Before dispatch' : 'After dispatch'}
          </Badge>
          {r.drugClass !== 'POM' && <Badge variant="outline">{r.drugClass.toLowerCase()}</Badge>}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {r.orderNumber} · {r.customer.name} · {r.customer.phone}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {r.uploadId ? (
          file ? (
            file.mime === 'application/pdf' ? (
              <a href={file.url} target="_blank" rel="noreferrer" className="text-sm underline">
                Open the prescription (PDF)
              </a>
            ) : (
              <a href={file.url} target="_blank" rel="noreferrer">
                <img src={file.url} alt="Prescription" className="max-h-72 w-full rounded-md border object-contain" />
              </a>
            )
          ) : (
            <p className="text-sm text-muted-foreground">{fileError ?? 'Loading the prescription…'}</p>
          )
        ) : (
          <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-900">
            No prescription uploaded. Reason given: {r.bypassReason ?? '—'}
          </p>
        )}
        <Input placeholder="Note (needed to reject)" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex gap-2">
          <Button
            disabled={decide.isPending}
            onClick={() => decide.mutate({ id: r.reviewId, approve: true, note: note || undefined })}
          >
            Approve
          </Button>
          <Button
            variant="outline"
            disabled={decide.isPending || note.trim().length < 3}
            onClick={() => decide.mutate({ id: r.reviewId, approve: false, note })}
          >
            Reject
          </Button>
        </div>
        <SaveError error={decide.error} />
      </CardContent>
    </Card>
  );
}
