import { useSyncExternalStore } from 'react';
import { DOCS_TO_LEAVE, type ImportOrder, SAMPLE_ORDERS, STAGES } from './data';

// The imports preview keeps its orders in this browser tab (sessionStorage).

const KEY = 'pharmaplex.imports-preview.v1';

function load(): ImportOrder[] {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ImportOrder[]) : SAMPLE_ORDERS;
  } catch {
    return SAMPLE_ORDERS;
  }
}

let orders = load();
const listeners = new Set<() => void>();

function set(next: ImportOrder[]) {
  orders = next;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(orders));
  } catch {
    // Storage can be unavailable; the preview still works for this page view.
  }
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useImportOrders = () => useSyncExternalStore(subscribe, () => orders);

const update = (id: string, change: (o: ImportOrder) => ImportOrder) =>
  set(orders.map((o) => (o.id === id ? change(o) : o)));

const now = () => new Date().toISOString();

/** What still blocks moving the order to its next stage. */
export function blockers(o: ImportOrder): string[] {
  if (o.stage === 0)
    return ['Superintendent pharmacist', 'Owner'].filter((r) => !o.approvals[r]).map((r) => `${r} approval`);
  return (DOCS_TO_LEAVE[o.stage] ?? []).filter((d) => !o.documents.includes(d));
}

export const importActions = {
  create(order: Omit<ImportOrder, 'id'>) {
    const next = Math.max(...orders.map((o) => Number(o.id.slice(-3)) || 0), 0) + 1;
    const id = `IMP-2026-${String(next).padStart(3, '0')}`;
    set([{ ...order, id }, ...orders]);
    return id;
  },
  approve(id: string, role: string) {
    update(id, (o) => ({ ...o, approvals: { ...o.approvals, [role]: now() } }));
  },
  addDocument(id: string, doc: string) {
    update(id, (o) => (o.documents.includes(doc) ? o : { ...o, documents: [...o.documents, doc] }));
  },
  advance(id: string) {
    update(id, (o) => {
      if (o.stage >= STAGES.length - 2 || blockers(o).length > 0) return o;
      const stage = o.stage + 1;
      const shipment =
        stage === 4 && !o.shipment
          ? {
              ref: o.mode === 'Sea' ? `B/L ${o.id.replace('IMP', 'APP')}` : `AWB 176-${o.id.slice(-3)}48921`,
              container: o.mode === 'Sea' ? 'Allocated at loading (20 ft)' : undefined,
              vessel: o.mode === 'Sea' ? 'Next sailing' : 'Lufthansa Cargo LH8420',
              etd: now(),
              eta: new Date(Date.now() + (o.mode === 'Sea' ? 21 : 4) * 86_400_000).toISOString(),
              port: o.mode === 'Sea' ? 'Apapa, Lagos' : 'MMIA cargo terminal, Lagos',
            }
          : stage === 5 && o.shipment
            ? { ...o.shipment, eta: now() }
            : o.shipment;
      return { ...o, stage, shipment, milestones: [...o.milestones, { stage, at: now() }] };
    });
  },
  receive(id: string) {
    update(id, (o) =>
      o.stage !== STAGES.length - 2
        ? o
        : {
            ...o,
            stage: STAGES.length - 1,
            milestones: [...o.milestones, { stage: STAGES.length - 1, at: now() }],
            received: o.lines.map((l, i) => ({
              productId: l.productId,
              batch: `${l.productId.slice(0, 2).toUpperCase()}26-${String(1100 + i * 37 + Number(o.id.slice(-3)))}`,
              expiry: `${2028 + (i % 2)}-${String(((i * 5) % 12) + 1).padStart(2, '0')}-28`,
              qty: l.qty,
            })),
          },
    );
  },
  reset() {
    set(SAMPLE_ORDERS);
  },
};
