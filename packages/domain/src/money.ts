/**
 * Money is always held as integer minor units in a bigint: cents for USD,
 * kobo for NGN (columns are still named *_kobo; ADR 0009). Which currency a
 * tenant's amounts are in is its `currency` setting. Never use JavaScript
 * floating-point numbers for money.
 */
export type Kobo = bigint;

export const KOBO_PER_NAIRA = 100n;

/** Parse a naira amount written as a string, such as "1250.50", into kobo. */
export function nairaToKobo(naira: string): Kobo {
  const trimmed = naira.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(trimmed)) {
    throw new Error(`Invalid naira amount: "${naira}"`);
  }
  const negative = trimmed.startsWith('-');
  const [whole = '0', fraction = ''] = trimmed.replace('-', '').split('.');
  const kobo = BigInt(whole) * KOBO_PER_NAIRA + BigInt(fraction.padEnd(2, '0'));
  return negative ? -kobo : kobo;
}

/** Format kobo as a naira string with a ₦ sign and thousands separators. */
export function formatNaira(kobo: Kobo): string {
  const negative = kobo < 0n;
  const abs = negative ? -kobo : kobo;
  const whole = (abs / KOBO_PER_NAIRA).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = (abs % KOBO_PER_NAIRA).toString().padStart(2, '0');
  return `${negative ? '-' : ''}₦${whole}.${fraction}`;
}

/** Nigerian VAT is 7.5%. Most medicines are exempt; the product decides. */
export const NG_VAT_BASIS_POINTS = 750n;

/** VAT on a net amount, rounded half up to the nearest kobo. */
export function vatOn(net: Kobo, basisPoints: bigint = NG_VAT_BASIS_POINTS): Kobo {
  return (net * basisPoints + 5_000n) / 10_000n;
}

/** Currencies a tenant can choose in Settings. All have two decimal places. */
export const CURRENCIES = {
  USD: { symbol: '$', name: 'US dollar' },
  NGN: { symbol: '₦', name: 'Nigerian naira' },
  EUR: { symbol: '€', name: 'Euro' },
  GBP: { symbol: '£', name: 'Pound sterling' },
  GHS: { symbol: 'GH₵', name: 'Ghanaian cedi' },
  KES: { symbol: 'KSh', name: 'Kenyan shilling' },
  ZAR: { symbol: 'R', name: 'South African rand' },
} as const;

export type CurrencyCode = keyof typeof CURRENCIES;

/** The default currency of a new tenant. */
export const DEFAULT_CURRENCY: CurrencyCode = 'USD';

export const currencySymbol = (currency: string): string =>
  (CURRENCIES as Record<string, { symbol: string }>)[currency]?.symbol ?? `${currency} `;

/** Minor units as a plain amount without a sign, for messages where the currency is known: "1,250.50". */
export const formatAmount = (minor: bigint): string => formatMoney(minor, 'XXX').replace(/^(-?)XXX /, '$1');

/** Format minor units in a currency: "$1,250.50", "₦1,250.50". */
export function formatMoney(minor: bigint, currency: string): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${currencySymbol(currency)}${whole}.${fraction}`;
}
