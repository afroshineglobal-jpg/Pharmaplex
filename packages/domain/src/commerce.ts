// Commerce foundations (ACR-07, ADR 0013): which channel may list a product,
// what an online prescription check asks for, how a stock reservation moves,
// and customer first and last names. Pure rules; the API applies them.

export const SALES_CHANNELS = ['RETAIL', 'WHOLESALE', 'BOTH', 'INTERNAL_ONLY'] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];

/** The two online channels. The till sells anything in stock, as before. */
export const ONLINE_CHANNELS = ['RETAIL', 'WHOLESALE'] as const;
export type OnlineChannel = (typeof ONLINE_CHANNELS)[number];

export const DRUG_CLASSES = ['OTC', 'POM', 'CONTROLLED', 'NARCOTIC', 'PSYCHOTROPIC'] as const;
export type DrugClass = (typeof DRUG_CLASSES)[number];

/** Classes a pharmacist must always check before dispatch, whatever the mode. */
export const CONTROLLED_CLASSES: readonly DrugClass[] = ['CONTROLLED', 'NARCOTIC', 'PSYCHOTROPIC'];
export const isControlled = (c: DrugClass) => CONTROLLED_CLASSES.includes(c);
export const needsPrescription = (c: DrugClass) => c !== 'OTC';

export interface Listable {
  active: boolean;
  salesChannel: SalesChannel;
  visibleOnline: boolean;
  visibleWholesale: boolean;
}

/** Whether the product's sales channel lets this channel sell it at all. */
export function channelAllows(product: Pick<Listable, 'salesChannel'>, channel: OnlineChannel): boolean {
  return product.salesChannel === 'BOTH' || product.salesChannel === channel;
}

/**
 * Listed on a channel: active, allowed by its sales channel, and switched on
 * for that channel. INTERNAL_ONLY products are never listed.
 */
export function isListed(product: Listable, channel: OnlineChannel): boolean {
  if (!product.active || !channelAllows(product, channel)) return false;
  return channel === 'RETAIL' ? product.visibleOnline : product.visibleWholesale;
}

// Prescriptions on online orders --------------------------------------------

export const RX_MODES = ['STRICT', 'SEMI_STRICT', 'BYPASS_ALLOWED'] as const;
export type RxMode = (typeof RX_MODES)[number];

/**
 * What one order line needs before it ships:
 * - NONE: nothing (OTC).
 * - APPROVED_BEFORE_DISPATCH: a prescription a pharmacist approved; the order waits in PENDING_RX.
 * - REVIEW_AFTER: ships; the pharmacist reviews the prescription after (SEMI_STRICT).
 * - REASON_REQUIRED: may ship without one if a written reason is given (BYPASS_ALLOWED).
 */
export type RxRequirement = 'NONE' | 'APPROVED_BEFORE_DISPATCH' | 'REVIEW_AFTER' | 'REASON_REQUIRED';

export function rxRequirement(drugClass: DrugClass, mode: RxMode): RxRequirement {
  if (!needsPrescription(drugClass)) return 'NONE';
  // Controlled, narcotic and psychotropic lines never bypass a pharmacist.
  if (isControlled(drugClass)) return 'APPROVED_BEFORE_DISPATCH';
  if (mode === 'SEMI_STRICT') return 'REVIEW_AFTER';
  if (mode === 'BYPASS_ALLOWED') return 'REASON_REQUIRED';
  return 'APPROVED_BEFORE_DISPATCH';
}

export interface RxLine {
  drugClass: DrugClass;
  /** A prescription is attached and a pharmacist approved it */
  approved?: boolean;
  /** A prescription is attached, not yet reviewed */
  attached?: boolean;
  bypassReason?: string | null;
}

export type RxGate =
  | { state: 'CLEAR'; reviewAfter: boolean }
  | { state: 'PENDING_RX'; lines: number[] }
  | { state: 'BLOCKED'; lines: number[]; message: string };

/**
 * The order's prescription gate. CLEAR lets it go on (reviewAfter: a
 * pharmacist still checks it later); PENDING_RX waits for a pharmacist;
 * BLOCKED means the customer must attach a prescription or give a reason.
 */
export function rxGate(lines: RxLine[], mode: RxMode): RxGate {
  const pending: number[] = [];
  const blocked: number[] = [];
  let reviewAfter = false;
  lines.forEach((l, i) => {
    const need = rxRequirement(l.drugClass, mode);
    if (need === 'APPROVED_BEFORE_DISPATCH') {
      if (l.approved) return;
      if (l.attached) pending.push(i);
      else blocked.push(i);
    } else if (need === 'REVIEW_AFTER') {
      if (l.approved) return;
      if (!l.attached) blocked.push(i);
      else reviewAfter = true;
    } else if (need === 'REASON_REQUIRED') {
      if (l.approved) return;
      // Attached or bypassed with a reason: ships, and the pharmacist sees it after.
      if (l.attached || l.bypassReason?.trim()) reviewAfter = true;
      else blocked.push(i);
    }
  });
  if (blocked.length) {
    return { state: 'BLOCKED', lines: blocked, message: 'Attach a prescription for the marked items' };
  }
  if (pending.length) return { state: 'PENDING_RX', lines: pending };
  return { state: 'CLEAR', reviewAfter };
}

// Stock reservations --------------------------------------------------------

export const RESERVATION_STATES = ['HELD', 'FIRM', 'CONSUMED', 'RELEASED', 'EXPIRED'] as const;
export type ReservationState = (typeof RESERVATION_STATES)[number];

const NEXT: Record<ReservationState, readonly ReservationState[]> = {
  HELD: ['FIRM', 'CONSUMED', 'RELEASED', 'EXPIRED'],
  FIRM: ['CONSUMED', 'RELEASED'],
  CONSUMED: [],
  RELEASED: [],
  EXPIRED: [],
};

export const canMoveReservation = (from: ReservationState, to: ReservationState) => NEXT[from].includes(to);

/** HELD (until it expires) and FIRM reservations take stock out of what can be sold. */
export function holdsStock(state: ReservationState, expiresAt: Date | null, now = new Date()): boolean {
  if (state === 'FIRM') return true;
  return state === 'HELD' && !!expiresAt && expiresAt > now;
}

/** On hand less what is held, never below zero. */
export const availableToSell = (onHand: number, reserved: number) => Math.max(0, onHand - reserved);

// Names ---------------------------------------------------------------------

/** "Mary Ann Smith" → first "Mary", last "Ann Smith" (as the database splits older names). */
export function splitName(full: string): { firstName: string; lastName: string } {
  const t = full.trim().replace(/\s+/g, ' ');
  const i = t.indexOf(' ');
  return i < 0 ? { firstName: t, lastName: '' } : { firstName: t.slice(0, i), lastName: t.slice(i + 1) };
}

export const joinName = (firstName: string, lastName: string) => `${firstName.trim()} ${lastName.trim()}`.trim();

// Distance ------------------------------------------------------------------

/** Straight-line distance in km between two points (haversine), used to pick the nearest location. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
