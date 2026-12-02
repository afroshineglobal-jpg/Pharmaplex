import { describe, expect, it } from 'vitest';
import { formatAmount, formatMoney, formatNaira, nairaToKobo, vatOn } from './money.js';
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
    expect(formatMoney(123456789n, 'USD')).toBe('$1,234,567.89');
    expect(formatMoney(-250n, 'USD')).toBe('-$2.50');
    expect(formatAmount(-75000n)).toBe('-750.00');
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

import { LooseUnitsNotAllowedError, priceLine } from './pricing.js';

describe('sale pricing', () => {
  const coartem = { packSize: 24, packPriceKobo: 450000n, packCostKobo: 324000n, sellLooseUnits: true, vatExempt: true };
  it('charges whole packs at the pack price and loose units at a rounded-up share', () => {
    // 1 pack + 6 tablets: 4,500.00 + 6 x 187.50
    expect(priceLine({ ...coartem, quantity: 30 })).toMatchObject({ packs: 1, loose: 6, amountKobo: 562500n, vatKobo: 0n, costKobo: 405000n });
    // 7 x ceil(450000/24 = 18750) on a pack that does not divide evenly
    expect(priceLine({ ...coartem, packPriceKobo: 100000n, quantity: 7 }).amountKobo).toBe(7n * 4167n);
  });
  it('adds VAT for products that are not exempt and refuses loose units when not allowed', () => {
    expect(priceLine({ ...coartem, quantity: 24, vatExempt: false }).vatKobo).toBe(33750n);
    expect(() => priceLine({ ...coartem, quantity: 5, sellLooseUnits: false })).toThrow(LooseUnitsNotAllowedError);
  });
});
