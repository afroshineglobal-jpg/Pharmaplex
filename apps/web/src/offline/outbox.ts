import type { CreatePrescriptionRequest, CreateSaleRequest, SaleDto } from '@pharmaplex/contracts';
import type { KeyValueStore } from './store';

/**
 * A prescription a pharmacist checked at this till while it was offline, sent
 * before the sale that needs it. The file is kept as bytes so any store can hold it.
 */
export interface PendingPrescription {
  request: CreatePrescriptionRequest;
  file?: { mime: string; data: ArrayBuffer };
}

/** A sale rung up at the till that the server has not stored yet. */
export interface OutboxEntry {
  request: CreateSaleRequest;
  /** Sent first, in order; both calls are safe to repeat */
  prescriptions?: PendingPrescription[];
  queuedAt: string;
  status: 'pending' | 'failed';
  /** Why the server refused it, for a failed entry */
  error?: string;
  attempts: number;
  totalKobo: string;
}

/** What the sender's errors mean for an entry. */
export type SendOutcome = 'retry-later' | 'refused';

export interface SyncResult {
  sent: SaleDto[];
  refused: number;
  /** Stopped early because the server could not be reached */
  stopped: boolean;
}

/**
 * Unsent sales, kept on the device in the order they were rung up. Each sale
 * carries the id the till made for it, and the server stores a sale id once,
 * so sending the same entry again (after a lost reply, or from two tabs) is safe.
 */
export class Outbox {
  private chain: Promise<unknown> = Promise.resolve();
  private syncing: Promise<SyncResult> | null = null;
  private listeners = new Set<(entries: OutboxEntry[]) => void>();

  constructor(private readonly store: KeyValueStore, private readonly key: string) {}

  /** Run changes one after another, so two changes never overwrite each other. */
  private change(work: (entries: OutboxEntry[]) => OutboxEntry[]): Promise<OutboxEntry[]> {
    const next = this.chain.then(async () => {
      const updated = work((await this.store.get<OutboxEntry[]>(this.key)) ?? []);
      await this.store.set(this.key, updated);
      this.listeners.forEach((l) => l(updated));
      return updated;
    });
    this.chain = next.catch(() => undefined);
    return next;
  }

  async list(): Promise<OutboxEntry[]> {
    await this.chain;
    return (await this.store.get<OutboxEntry[]>(this.key)) ?? [];
  }

  subscribe(listener: (entries: OutboxEntry[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  add(request: CreateSaleRequest, totalKobo: string, prescriptions: PendingPrescription[] = [], now = new Date()) {
    return this.change((list) =>
      list.some((e) => e.request.id === request.id)
        ? list
        : [...list, { request, queuedAt: now.toISOString(), status: 'pending', attempts: 0, totalKobo, ...(prescriptions.length ? { prescriptions } : {}) }],
    );
  }

  retry(id: string) {
    return this.change((list) => list.map((e) => (e.request.id === id ? { ...e, status: 'pending' as const, error: undefined } : e)));
  }

  discard(id: string) {
    return this.change((list) => list.filter((e) => e.request.id !== id));
  }

  /**
   * Send pending sales oldest first. A sale the server stores (or already had)
   * leaves the outbox; one it refuses is kept as failed for a person to look at;
   * if the server can't be reached, stop and try again later.
   */
  sync(send: (entry: OutboxEntry) => Promise<SaleDto>, classify: (err: unknown) => SendOutcome): Promise<SyncResult> {
    this.syncing ??= (async () => {
      const result: SyncResult = { sent: [], refused: 0, stopped: false };
      try {
        for (const entry of await this.list()) {
          if (entry.status !== 'pending') continue;
          try {
            const sale = await send(entry);
            result.sent.push(sale);
            await this.change((list) => list.filter((e) => e.request.id !== entry.request.id));
          } catch (err) {
            if (classify(err) === 'retry-later') {
              await this.change((list) => list.map((e) => (e.request.id === entry.request.id ? { ...e, attempts: e.attempts + 1 } : e)));
              result.stopped = true;
              break;
            }
            result.refused++;
            const error = err instanceof Error ? err.message : 'The server refused this sale';
            await this.change((list) =>
              list.map((e) => (e.request.id === entry.request.id ? { ...e, status: 'failed' as const, error, attempts: e.attempts + 1 } : e)),
            );
          }
        }
        return result;
      } finally {
        this.syncing = null;
      }
    })();
    return this.syncing;
  }
}

/** Base units of each product waiting in the outbox for a location, to take off the shelf count. */
export function pendingUnits(entries: OutboxEntry[], locationId: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    if (e.request.locationId !== locationId) continue;
    for (const l of e.request.lines) out.set(l.productId, (out.get(l.productId) ?? 0) + l.quantity);
  }
  return out;
}
