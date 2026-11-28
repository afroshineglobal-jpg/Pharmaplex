/**
 * Money is always held as integer minor units (kobo for NGN) in a bigint.
 * Never use JavaScript floating-point numbers for money.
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
