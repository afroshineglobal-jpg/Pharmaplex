import { formatAmount, vatOn } from './money.js';

/**
 * Phone numbers are how a customer is known. Nigerian numbers may be written
 * 0803 123 4567, 803 123 4567, 234 803 123 4567 or +234 803 123 4567; all of
 * them become +2348031234567. Numbers from other countries need their + and
 * country code. Returns null for anything that isn't a phone number.
 */
export function normalisePhone(input: string): string | null {
  const raw = input.trim();
  const digits = raw.replace(/[\s().-]/g, '');
  if (!/^\+?\d+$/.test(digits)) return null;
  let n: string;
  if (digits.startsWith('+')) n = digits;
  else if (digits.startsWith('234')) n = `+${digits}`;
  else if (digits.startsWith('0') && digits.length === 11) n = `+234${digits.slice(1)}`;
  else if (digits.length === 10 && /^[789]/.test(digits)) n = `+234${digits}`;
  else return null;
  if (n.startsWith('+234')) return /^\+234[789][01]\d{8}$/.test(n) ? n : null;
  return /^\+[1-9]\d{7,14}$/.test(n) ? n : null;
}

/** +2348031234567 -> 0803 123 4567 */
export function displayPhone(phone: string): string {
  const m = /^\+234(\d{3})(\d{3})(\d{4})$/.exec(phone);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : phone;
}

export interface LoyaltyRules {
  /** One point for every this much paid */
  earnEveryKobo: bigint;
  /** What one point is worth when spent */
  pointValueKobo: bigint;
  minRedeemPoints: number;
  /** Prescription-only items earn points and take discount codes */
  prescriptionItemsEligible: boolean;
}

export const DEFAULT_LOYALTY: LoyaltyRules = {
  earnEveryKobo: 10_000n,
  pointValueKobo: 100n,
  minRedeemPoints: 500,
  prescriptionItemsEligible: true,
};

/** Points earned on an amount paid: whole points only. */
export function pointsEarned(paidKobo: bigint, rules: LoyaltyRules): number {
  if (paidKobo <= 0n) return 0;
  return Number(paidKobo / rules.earnEveryKobo);
}

export interface DiscountCodeRule {
  code: string;
  kind: 'PERCENT' | 'FIXED';
  /** For PERCENT: 1000 = 10% */
  percentBps: number | null;
  /** For FIXED */
  amountKobo: bigint | null;
  maxDiscountKobo: bigint | null;
  minSpendKobo: bigint;
  startsOn: string | null;
  endsOn: string | null;
  /** Empty: every branch */
  locationIds: string[];
  /** Empty: the whole basket */
  productIds: string[];
}

export class DiscountCodeError extends Error {}

/** Why a code can't be used on this sale, or null if it can. Dates are Lagos calendar days, YYYY-MM-DD. */
export function codeProblem(rule: DiscountCodeRule, at: { date: string; locationId: string }): string | null {
  if (rule.startsOn && at.date < rule.startsOn) return `${rule.code} starts on ${rule.startsOn}`;
  if (rule.endsOn && at.date > rule.endsOn) return `${rule.code} ended on ${rule.endsOn}`;
  if (rule.locationIds.length && !rule.locationIds.includes(at.locationId)) return `${rule.code} can't be used at this branch`;
  return null;
}

/** What a code takes off, given the eligible items' amount before VAT. Throws DiscountCodeError if the spend is too low. */
export function codeDiscountKobo(rule: DiscountCodeRule, eligibleKobo: bigint): bigint {
  if (eligibleKobo <= 0n) throw new DiscountCodeError(`Nothing in this sale can take ${rule.code}`);
  if (eligibleKobo < rule.minSpendKobo) throw new DiscountCodeError(`${rule.code} needs a spend of at least ${formatAmount(rule.minSpendKobo)}`);
  let off = rule.kind === 'PERCENT' ? (eligibleKobo * BigInt(rule.percentBps ?? 0)) / 10_000n : (rule.amountKobo ?? 0n);
  if (rule.maxDiscountKobo !== null && off > rule.maxDiscountKobo) off = rule.maxDiscountKobo;
  return off > eligibleKobo ? eligibleKobo : off;
}

/**
 * Share an amount across lines in proportion to their weights; the last line
 * with any weight takes the rounding, so the shares always add up exactly.
 */
export function shareOut(total: bigint, weights: bigint[]): bigint[] {
  const sum = weights.reduce((t, w) => t + w, 0n);
  if (total <= 0n || sum <= 0n) return weights.map(() => 0n);
  if (total > sum) throw new Error('Cannot take off more than the lines are worth');
  const last = weights.reduce((li, w, i) => (w > 0n ? i : li), -1);
  let left = total;
  return weights.map((w, i) => {
    if (i === last) return left;
    const s = (total * w) / sum;
    left -= s;
    return s;
  });
}

export interface BasketLine {
  /** Before VAT and before any discount */
  amountKobo: bigint;
  vatExempt: boolean;
  /** Can take a discount code and points (and earns points) */
  eligible: boolean;
  /** Can take the discount code (eligible, and a product the code covers) */
  codeApplies: boolean;
}

export interface PricedBasketLine {
  /** After discounts, before VAT */
  amountKobo: bigint;
  /** Code and points taken off this line */
  discountKobo: bigint;
  vatKobo: bigint;
}

export interface PricedBasket {
  lines: PricedBasketLine[];
  /** Before discounts and VAT */
  grossKobo: bigint;
  codeKobo: bigint;
  pointsKobo: bigint;
  /** After discounts, before VAT */
  subtotalKobo: bigint;
  vatKobo: bigint;
  totalKobo: bigint;
  /** The most that points could pay for on this sale, before VAT */
  pointsRoomKobo: bigint;
  /** Eligible lines' total after discounts, with VAT: what points are earned on */
  earnBaseKobo: bigint;
}

/**
 * Take a discount code amount off the lines it applies to, then a points amount
 * off the eligible lines, both before VAT, and work out VAT on what is left.
 * The till and the server both price a sale with this, so they always agree.
 */
export function priceBasket(
  lines: BasketLine[],
  off: { codeKobo: bigint; pointsKobo: bigint; /** The company's tax rate (Settings); 7.5% if not given */ taxBps?: number },
): PricedBasket {
  const taxBps = BigInt(off.taxBps ?? 750);
  const codeShares = shareOut(off.codeKobo, lines.map((l) => (l.codeApplies && l.eligible ? l.amountKobo : 0n)));
  const afterCode = lines.map((l, i) => l.amountKobo - codeShares[i]!);
  const pointsRoomKobo = afterCode.reduce((t, a, i) => t + (lines[i]!.eligible ? a : 0n), 0n);
  if (off.pointsKobo > pointsRoomKobo) throw new DiscountCodeError('Points can pay for no more than the eligible items cost');
  const pointShares = shareOut(off.pointsKobo, afterCode.map((a, i) => (lines[i]!.eligible ? a : 0n)));
  const priced = lines.map((l, i) => {
    const amountKobo = afterCode[i]! - pointShares[i]!;
    return { amountKobo, discountKobo: codeShares[i]! + pointShares[i]!, vatKobo: l.vatExempt ? 0n : vatOn(amountKobo, taxBps) };
  });
  const grossKobo = lines.reduce((t, l) => t + l.amountKobo, 0n);
  const subtotalKobo = priced.reduce((t, l) => t + l.amountKobo, 0n);
  const vatKobo = priced.reduce((t, l) => t + l.vatKobo, 0n);
  const earnBaseKobo = priced.reduce((t, l, i) => t + (lines[i]!.eligible ? l.amountKobo + l.vatKobo : 0n), 0n);
  return {
    lines: priced, grossKobo, codeKobo: off.codeKobo, pointsKobo: off.pointsKobo,
    subtotalKobo, vatKobo, totalKobo: subtotalKobo + vatKobo, pointsRoomKobo, earnBaseKobo,
  };
}

/** Points to kobo, and the most points that can be spent on a sale. */
export function pointsToKobo(points: number, rules: LoyaltyRules): bigint {
  return BigInt(points) * rules.pointValueKobo;
}
export function maxRedeemablePoints(balance: number, roomKobo: bigint, rules: LoyaltyRules): number {
  const byRoom = Number(roomKobo / rules.pointValueKobo);
  const n = Math.min(balance, byRoom);
  return n >= rules.minRedeemPoints ? n : 0;
}
