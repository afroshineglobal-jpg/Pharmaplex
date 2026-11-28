/**
 * A small key-value store on the device, in IndexedDB, so the till keeps its
 * product list, shift and unsent sales through a reload or a lost connection.
 * Falls back to memory when IndexedDB is unavailable (private windows, old browsers).
 */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

export function memoryStore(): KeyValueStore {
  const map = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => structuredClone(map.get(key)) as T | undefined,
    set: async (key, value) => { map.set(key, structuredClone(value)); },
    del: async (key) => { map.delete(key); },
  };
}

function indexedDbStore(): KeyValueStore {
  let db: Promise<IDBDatabase> | null = null;
  const open = () =>
    (db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open('pharmaplex', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const run = async <T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    const tx = (await open()).transaction('kv', mode);
    const req = work(tx.objectStore('kv'));
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(req.result as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  };
  return {
    get: <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key)),
    set: async (key, value) => { await run('readwrite', (s) => s.put(value, key)); },
    del: async (key) => { await run('readwrite', (s) => s.delete(key)); },
  };
}

function pick(): KeyValueStore {
  try {
    if (typeof indexedDB !== 'undefined') {
      const store = indexedDbStore();
      const fallback = memoryStore();
      let broken = false;
      // If IndexedDB fails at runtime (blocked storage), carry on in memory.
      const guard = <A extends unknown[], R>(f: (...a: A) => Promise<R>, g: (...a: A) => Promise<R>) =>
        async (...a: A) => {
          if (broken) return g(...a);
          try { return await f(...a); } catch { broken = true; return g(...a); }
        };
      return {
        get: guard(store.get, fallback.get) as KeyValueStore['get'],
        set: guard(store.set, fallback.set),
        del: guard(store.del, fallback.del),
      };
    }
  } catch { /* fall through */ }
  return memoryStore();
}

export const deviceStore: KeyValueStore = pick();
