import { useSyncExternalStore } from 'react';

export interface CartLine {
  productId: string;
  packs: number;
}

const KEY = 'ppx-shop-cart';
const EMPTY: CartLine[] = [];
const listeners = new Set<() => void>();
let cached: CartLine[] | undefined;

function read(): CartLine[] {
  if (cached) return cached;
  try {
    cached = (JSON.parse(localStorage.getItem(KEY) ?? '[]') as CartLine[]).filter((l) => l.packs > 0);
  } catch {
    cached = [];
  }
  return cached;
}

function write(lines: CartLine[]) {
  cached = lines.filter((l) => l.packs > 0);
  try {
    localStorage.setItem(KEY, JSON.stringify(cached));
  } catch {
    // Private mode: the cart lasts for this tab only.
  }
  listeners.forEach((l) => l());
}

export const cart = {
  add(productId: string, packs = 1) {
    const lines = read();
    const found = lines.find((l) => l.productId === productId);
    write(
      found
        ? lines.map((l) => (l.productId === productId ? { ...l, packs: l.packs + packs } : l))
        : [...lines, { productId, packs }],
    );
  },
  set(productId: string, packs: number) {
    write(read().map((l) => (l.productId === productId ? { ...l, packs } : l)));
  },
  remove(productId: string) {
    write(read().filter((l) => l.productId !== productId));
  },
  clear() {
    write([]);
  },
};

export const useCart = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => EMPTY,
  );
