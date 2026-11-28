import { describe, expect, it } from 'vitest';
import { formatNaira, nairaToKobo, vatOn } from './money.js';
import { InsufficientStockError, pickFefo } from './fefo.js';

describe('money', () => {
  it('parses naira strings into kobo without floating point', () => {
    expect(nairaToKobo('1250.5')).toBe(125050n);
    expect(nairaToKobo('0.1')).toBe(10n);
    expect(nairaToKobo('-3')).toBe(-300n);
    expect(() => nairaToKobo('1.234')).toThrow();
  });
  it('formats kobo as naira', () => {
    expect(formatNaira(123456789n)).toBe('₦1,234,567.89');
    expect(formatNaira(-5n)).toBe('-₦0.05');
  });
  it('computes 7.5% VAT rounded to the kobo', () => {
    expect(vatOn(10_000n)).toBe(750n);
    expect(vatOn(1_001n)).toBe(75n);
  });
});

describe('pickFefo', () => {
  const batches = [
    { batchId: 'b', batchNumber: 'B2', expiryDate: '2027-06-30', available: 50 },
    { batchId: 'a', batchNumber: 'A1', expiryDate: '2027-01-31', available: 10 },
    { batchId: 'x', batchNumber: 'X0', expiryDate: '2026-10-31', available: 99 },
  ];
  it('picks the earliest-expiring batch first and skips expired stock', () => {
    expect(pickFefo(batches, 25, '2026-11-28')).toEqual([
      { batchId: 'a', batchNumber: 'A1', expiryDate: '2027-01-31', quantity: 10 },
      { batchId: 'b', batchNumber: 'B2', expiryDate: '2027-06-30', quantity: 15 },
    ]);
  });
  it('refuses to oversell', () => {
    expect(() => pickFefo(batches, 61, '2026-11-28')).toThrow(InsufficientStockError);
  });
});

import { suggestReorderPacks } from './reorder.js';

describe('reorder suggestion', () => {
  it('orders whole packs up to three times the reorder level, less what is on order', () => {
    // level 48 tablets, target 144; 10 on hand -> 134 short -> 6 packs of 24
    expect(suggestReorderPacks({ onHand: 10, onOrder: 0, reorderLevel: 48, packSize: 24 })).toBe(6);
    expect(suggestReorderPacks({ onHand: 10, onOrder: 96, reorderLevel: 48, packSize: 24 })).toBe(2);
    expect(suggestReorderPacks({ onHand: 10, onOrder: 200, reorderLevel: 48, packSize: 24 })).toBe(0);
  });
  it('suggests nothing when stock is not low or there is no reorder level', () => {
    expect(suggestReorderPacks({ onHand: 48, onOrder: 0, reorderLevel: 48, packSize: 24 })).toBe(0);
    expect(suggestReorderPacks({ onHand: 0, onOrder: 0, reorderLevel: 0, packSize: 24 })).toBe(0);
  });
});
