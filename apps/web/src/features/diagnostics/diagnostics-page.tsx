import { ApiError } from '@pharmaplex/api-client';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useIntervalTick,
} from '@pharmaplex/ui';
import { Activity, Send } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useOutboxStats, useRecordPing } from './api/use-diagnostics';

const ago = (iso: string, now: number) => {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : new Date(iso).toLocaleString();
};

/**
 * System → Diagnostics. Sends a ping through the whole event path (command,
 * outbox, relay, queue, worker) and shows whether events are flowing.
 */
export function DiagnosticsPage() {
  const stats = useOutboxStats();
  const ping = useRecordPing();
  const [note, setNote] = useState('');
  const now = useIntervalTick(1000);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    ping.mutate(note.trim() || null, { onSuccess: () => setNote('') });
  };

  const waiting = stats.data?.unpublished ?? 0;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Activity className="size-6 text-primary" aria-hidden /> Diagnostics
          </h1>
          <p className="text-sm text-muted-foreground">Check that events flow from the API through the worker.</p>
        </div>
        {stats.dataUpdatedAt > 0 && (
          <span className="text-xs text-muted-foreground">
            Updated {ago(new Date(stats.dataUpdatedAt).toISOString(), now)}
          </span>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Event flow</CardTitle>
            <CardDescription>Events waiting in the outbox for the worker to pick up.</CardDescription>
          </CardHeader>
          <CardContent>
            {stats.isPending ? (
              <Skeleton className="h-10 w-40" />
            ) : stats.isError ? (
              <ErrorNote error={stats.error} />
            ) : (
              <div className="flex items-center gap-3">
                <span className="text-4xl font-bold tabular-nums">{waiting}</span>
                {waiting === 0 ? (
                  <Badge variant="success">Flowing</Badge>
                ) : (
                  <Badge variant="warning">
                    Waiting since {stats.data.oldestUnpublishedAt ? ago(stats.data.oldestUnpublishedAt, now) : '…'}
                  </Badge>
                )}
              </div>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              If this stays above zero, the worker is not running or cannot reach the database or Redis.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Send a ping</CardTitle>
            <CardDescription>Records one test event. It touches no business data.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="ping-note">Note (optional)</Label>
                <Input
                  id="ping-note"
                  value={note}
                  maxLength={200}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Checking after deploy"
                />
              </div>
              <Button type="submit" disabled={ping.isPending}>
                <Send /> {ping.isPending ? 'Sending…' : 'Send ping'}
              </Button>
              {ping.isError && <ErrorNote error={ping.error} />}
              {ping.isSuccess && (
                <p className="text-sm text-success">Recorded. It should leave the outbox within a few seconds.</p>
              )}
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent pings</CardTitle>
        </CardHeader>
        <CardContent>
          {stats.data && stats.data.recentPings.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pings yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Note</TableHead>
                  <TableHead>Event id</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(stats.data?.recentPings ?? []).map((p) => (
                  <TableRow key={p.eventId}>
                    <TableCell className="whitespace-nowrap">{ago(p.occurredAt, now)}</TableCell>
                    <TableCell>{p.note ?? <span className="text-muted-foreground">none</span>}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{p.eventId}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function ErrorNote({ error }: { error: Error }) {
  const api = error instanceof ApiError ? error : null;
  return (
    <Alert variant="destructive">
      <AlertTitle>{api?.status === 403 ? 'Not allowed' : 'Something went wrong'}</AlertTitle>
      <AlertDescription>
        {error.message}
        {api?.requestId && <span className="block font-mono text-xs">Request id {api.requestId}</span>}
      </AlertDescription>
    </Alert>
  );
}
