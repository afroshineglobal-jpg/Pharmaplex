/**
 * FEFO: first expired, first out. Stock is always picked from the batch that
 * expires soonest, skipping batches that have already expired.
 */
export interface BatchStock {
  batchId: string;
  batchNumber: string;
  /** ISO date, YYYY-MM-DD */
  expiryDate: string;
  /** Available quantity in base units (for example tablets) */
  available: number;
}

export interface FefoPick {
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
}

export class InsufficientStockError extends Error {
  constructor(
    public readonly requested: number,
    public readonly available: number,
  ) {
    super(`Requested ${requested} units but only ${available} are available`);
    this.name = 'InsufficientStockError';
  }
}

export function pickFefo(batches: BatchStock[], quantity: number, today: string): FefoPick[] {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new Error('Quantity must be a positive whole number of base units');
  }
  const usable = batches
    .filter((b) => b.available > 0 && b.expiryDate > today)
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.batchNumber.localeCompare(b.batchNumber));

  const total = usable.reduce((sum, b) => sum + b.available, 0);
  if (total < quantity) throw new InsufficientStockError(quantity, total);

  const picks: FefoPick[] = [];
  let remaining = quantity;
  for (const b of usable) {
    if (remaining === 0) break;
    const take = Math.min(b.available, remaining);
    picks.push({ batchId: b.batchId, batchNumber: b.batchNumber, expiryDate: b.expiryDate, quantity: take });
    remaining -= take;
  }
  return picks;
}
