/**
 * Supplier rating (ADR 0011): a 0–5 score from what is known of
 *   on-time deliveries (35%), complete deliveries (35%), price (15%) and the
 *   owner's own stars (15%). Parts with no data are left out and the rest
 *   re-weighted, so a new supplier is rated on price and the owner's view.
 */
export interface ScoreParts {
  onTimePercent: number | null;
  fillRatePercent: number | null;
  /** 100 = always the cheapest catalogue price. */
  priceIndex: number | null;
  ownerStars: number | null;
}

const WEIGHTS = { onTime: 0.35, fill: 0.35, price: 0.15, owner: 0.15 };

/** Price index to 0–1: cheapest = 1, 20% dearer than the cheapest or worse = 0. */
const priceComponent = (index: number) => Math.max(0, Math.min(1, (index - 80) / 20));

export function supplierScore(p: ScoreParts): number | null {
  const parts: [number, number][] = [];
  if (p.onTimePercent !== null) parts.push([WEIGHTS.onTime, p.onTimePercent / 100]);
  if (p.fillRatePercent !== null) parts.push([WEIGHTS.fill, p.fillRatePercent / 100]);
  if (p.priceIndex !== null) parts.push([WEIGHTS.price, priceComponent(p.priceIndex)]);
  if (p.ownerStars !== null) parts.push([WEIGHTS.owner, p.ownerStars / 5]);
  if (parts.length === 0) return null;
  const weight = parts.reduce((s, [w]) => s + w, 0);
  const value = parts.reduce((s, [w, v]) => s + w * v, 0) / weight;
  return Math.round(value * 50 + 1e-9) / 10;
}
