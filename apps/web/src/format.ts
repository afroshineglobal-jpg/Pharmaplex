import { formatNaira } from '@pharmaplex/domain';

export const naira = (kobo: string | bigint) => formatNaira(typeof kobo === 'bigint' ? kobo : BigInt(kobo));

/** Large amounts for headline figures: ₦19.43m, ₦842.5k */
export function nairaShort(kobo: string | bigint): string {
  const n = Number(typeof kobo === 'bigint' ? kobo : BigInt(kobo)) / 100;
  if (Math.abs(n) >= 1_000_000_000) return `₦${(n / 1_000_000_000).toFixed(2)}bn`;
  if (Math.abs(n) >= 1_000_000) return `₦${(n / 1_000_000).toFixed(2)}m`;
  if (Math.abs(n) >= 100_000) return `₦${(n / 1_000).toFixed(1)}k`;
  return naira(kobo);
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
