import { useCallback, useEffect, useState } from 'react';
import type { PharmacistDto, SaleDto, SessionUser, ShiftDto, TillLoyaltyDto, TillProductDto } from '@pharmaplex/contracts';
import { api, isTemporary } from '../api';
import { Outbox, type OutboxEntry, type PendingPrescription } from './outbox';
import { deviceStore } from './store';

const scope = (user: SessionUser) => `${user.tenant.id}:${user.id}`;

/** What the till last saw from the server, kept on the device for when the connection drops. */
export const tillCache = {
  products: (user: SessionUser, locationId: string) => deviceStore.get<TillProductDto[]>(`till-products:${scope(user)}:${locationId}`),
  saveProducts: (user: SessionUser, locationId: string, rows: TillProductDto[]) =>
    deviceStore.set(`till-products:${scope(user)}:${locationId}`, rows),
  shift: (user: SessionUser) => deviceStore.get<ShiftDto | null>(`shift:${scope(user)}`),
  saveShift: (user: SessionUser, shift: ShiftDto | null) => deviceStore.set(`shift:${scope(user)}`, shift),
  loyalty: (user: SessionUser, locationId: string) => deviceStore.get<TillLoyaltyDto>(`till-loyalty:${scope(user)}:${locationId}`),
  saveLoyalty: (user: SessionUser, locationId: string, l: TillLoyaltyDto) => deviceStore.set(`till-loyalty:${scope(user)}:${locationId}`, l),
  pharmacists: (user: SessionUser) => deviceStore.get<PharmacistDto[]>(`pharmacists:${scope(user)}`),
  savePharmacists: (user: SessionUser, rows: PharmacistDto[]) => deviceStore.set(`pharmacists:${scope(user)}`, rows),
};

/** Send prescriptions checked at the till: the record first, then its file. Both are safe to send again. */
export async function sendPrescriptions(list: PendingPrescription[]) {
  for (const rx of list) {
    await api.createPrescription(rx.request);
    if (rx.file) await api.uploadPrescriptionFile(rx.request.id, rx.file);
  }
}

const boxes = new Map<string, Outbox>();
/** The unsent sales of the person signed in, one outbox per person on this device. */
export function outboxFor(user: SessionUser): Outbox {
  const key = `outbox:${scope(user)}`;
  let box = boxes.get(key);
  if (!box) boxes.set(key, (box = new Outbox(deviceStore, key)));
  return box;
}

const SYNC_EVERY_MS = 15_000;

/**
 * Keeps the outbox moving: sends waiting sales when the page opens, when the
 * browser says it is back online, and every 15 seconds. Reports whether the
 * server answered last time, and calls onSent after any sale got through.
 */
export function useTillSync(user: SessionUser, onSent: (sales: SaleDto[]) => void) {
  const box = outboxFor(user);
  const [entries, setEntries] = useState<OutboxEntry[]>([]);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  const syncNow = useCallback(async () => {
    const r = await box.sync(
      async (entry) => { await sendPrescriptions(entry.prescriptions ?? []); return api.createSale(entry.request); },
      (e) => (isTemporary(e) ? 'retry-later' : 'refused'),
    );
    setOnline(!r.stopped && navigator.onLine);
    if (r.sent.length) onSent(r.sent);
    return r;
  }, [box, onSent]);

  useEffect(() => {
    box.list().then(setEntries);
    const off = box.subscribe(setEntries);
    const goOnline = () => { setOnline(true); syncNow(); };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    syncNow();
    const timer = window.setInterval(syncNow, SYNC_EVERY_MS);
    return () => {
      off();
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.clearInterval(timer);
    };
  }, [box, syncNow]);

  return { box, entries, online, setOnline, syncNow };
}
