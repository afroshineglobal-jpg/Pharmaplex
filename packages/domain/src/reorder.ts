/** Restock up to this many times the reorder level. */
export const REORDER_TARGET_MULTIPLE = 3;

export interface ReorderInput {
  /** Unexpired base units on hand */
  onHand: number;
  /** Base units already on open purchase orders */
  onOrder: number;
  /** Base units; under this the product is low */
  reorderLevel: number;
  packSize: number;
}

/**
 * Whole packs to order so that stock plus what is already on order reaches
 * REORDER_TARGET_MULTIPLE x the reorder level. Zero when the product is not
 * low, or when enough is already on order.
 */
export function suggestReorderPacks({ onHand, onOrder, reorderLevel, packSize }: ReorderInput): number {
  if (reorderLevel <= 0 || onHand >= reorderLevel) return 0;
  const shortfall = reorderLevel * REORDER_TARGET_MULTIPLE - onHand - onOrder;
  if (shortfall <= 0) return 0;
  return Math.ceil(shortfall / Math.max(packSize, 1));
}
