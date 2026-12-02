import { currencySymbol, DEFAULT_CURRENCY, formatMoney } from '@pharmaplex/domain';

// The signed-in tenant's currency (Settings). Every amount on screen goes
// through money() or sym(), so changing it in Settings changes them all.
let currency: string = DEFAULT_CURRENCY;

/** Called when the session loads or Settings change the currency. */
export function setCurrency(code: string | null | undefined) {
  if (code) currency = code;
}

export const currentCurrency = () => currency;

const DEFAULT_METHOD_LABEL: Record<string, string> = {
  CASH: 'Cash',
  TRANSFER: 'Bank transfer',
  CARD: 'Card',
  MOBILE_MONEY: 'Mobile money',
  INSURANCE: 'Insurance',
};

interface CompanyInfo {
  currency?: string;
  taxName?: string;
  taxRateBps?: number;
  paymentMethods?: { method: string; label: string }[];
}

let tax = { name: 'VAT', bps: 750 };
let methods: { method: string; label: string }[] = ['CASH', 'TRANSFER', 'CARD'].map((m) => ({ method: m, label: DEFAULT_METHOD_LABEL[m]! }));

/** Called when the session loads: currency, tax and the till's tenders from Settings (ADR 0012). */
export function setCompany(t: CompanyInfo | null | undefined) {
  if (!t) return;
  setCurrency(t.currency);
  if (t.taxName !== undefined && t.taxRateBps !== undefined) tax = { name: t.taxName, bps: t.taxRateBps };
  if (t.paymentMethods?.length) methods = t.paymentMethods;
}

/** The company's tax rate in basis points (750 = 7.5%). */
export const taxBps = () => tax.bps;
/** The tax's name: "VAT", "Sales tax". */
export const taxName = () => tax.name;
/** "VAT 7.5%" for receipts and totals. */
export const taxLabel = () => `${tax.name} ${+(tax.bps / 100).toFixed(2)}%`;
/** The tenders the till offers, in order. */
export const paymentMethods = () => methods;
/** The company's name for a tender, or the standard one for a tender since switched off. */
export const methodLabel = (method: string) =>
  methods.find((m) => m.method === method)?.label ?? DEFAULT_METHOD_LABEL[method] ?? method;

/** The currency sign, for labels and input prefixes: "$". */
export const sym = () => currencySymbol(currency);

/** Minor units (cents, kobo) as money in the tenant's currency: "$1,250.50". */
export const money = (minor: string | bigint) => formatMoney(typeof minor === 'bigint' ? minor : BigInt(minor), currency);

/** Older name of money(), used by the existing pages. */
export const naira = money;

/** Large amounts for headline figures: $19.43m, $842.5k */
export function nairaShort(minor: string | bigint): string {
  const n = Number(typeof minor === 'bigint' ? minor : BigInt(minor)) / 100;
  if (Math.abs(n) >= 1_000_000_000) return `${sym()}${(n / 1_000_000_000).toFixed(2)}bn`;
  if (Math.abs(n) >= 1_000_000) return `${sym()}${(n / 1_000_000).toFixed(2)}m`;
  if (Math.abs(n) >= 10_000) return `${sym()}${(n / 1_000).toFixed(1)}k`;
  return money(minor);
}

/** Money typed by a user ("1,250.50", "$1250") as minor units in a string; null if it isn't money. */
export function parseMoney(text: string): string | null {
  const t = text.replace(/[^\d.]/g, '');
  return /^\d+(\.\d{1,2})?$/.test(t) ? String(Math.round(Number(t) * 100)) : null;
}

/** "pack of 24 tablets", "pack of 1 inhaler" */
export function packOf(packSize: number, unitName: string): string {
  return `pack of ${packSize} ${plural(unitName, packSize)}`;
}

/** 53 tablets in packs of 24 -> "2 packs + 5 tablets" */
export function packs(units: number, packSize: number, unitName: string): string {
  if (packSize <= 1) return `${units} ${plural(unitName, units)}`;
  const p = Math.floor(units / packSize);
  const rest = units % packSize;
  const parts = [];
  if (p) parts.push(`${p} ${p === 1 ? 'pack' : 'packs'}`);
  if (rest || !p) parts.push(`${rest} ${plural(unitName, rest)}`);
  return parts.join(' + ');
}

function plural(word: string, n: number) {
  if (n === 1) return word;
  if (/(s|x|ch|sh)$/.test(word)) return `${word}es`;
  return `${word}s`;
}

export function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
}

export function daysUntil(iso: string): number {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
  return Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}
