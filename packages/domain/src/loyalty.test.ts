import { describe, expect, it } from 'vitest';
import {
  codeDiscountKobo, codeProblem, DEFAULT_LOYALTY, DiscountCodeError, displayPhone, maxRedeemablePoints,
  normalisePhone, pointsEarned, priceBasket, shareOut, type DiscountCodeRule,
} from './loyalty.js';

const rule = (r: Partial<DiscountCodeRule>): DiscountCodeRule => ({
  code: 'SAVE10', kind: 'PERCENT', percentBps: 1000, amountKobo: null, maxDiscountKobo: null, minSpendKobo: 0n,
  startsOn: null, endsOn: null, locationIds: [], productIds: [], ...r,
});

describe('phone numbers', () => {
  it('writes every Nigerian form the same way', () => {
    for (const n of ['08031234567', '0803 123 4567', '803-123-4567', '2348031234567', '+234 803 123 4567', '(0803) 123 4567']) {
      expect(normalisePhone(n)).toBe('+2348031234567');
    }
    expect(normalisePhone('09161234567')).toBe('+2349161234567');
    expect(normalisePhone('+447911123456')).toBe('+447911123456');
    expect(displayPhone('+2348031234567')).toBe('0803 123 4567');
  });
  it('refuses what is not a mobile number', () => {
    for (const n of ['', '12345', '0803123456', '080312345678', '01234567890', 'abc', '+234123']) expect(normalisePhone(n)).toBeNull();
  });
});

describe('discount codes', () => {
  it('works out percent and fixed amounts, with caps and minimum spend', () => {
    expect(codeDiscountKobo(rule({}), 450_000n)).toBe(45_000n);
    expect(codeDiscountKobo(rule({ maxDiscountKobo: 20_000n }), 450_000n)).toBe(20_000n);
    expect(codeDiscountKobo(rule({ kind: 'FIXED', percentBps: null, amountKobo: 100_000n }), 60_000n)).toBe(60_000n);
    expect(() => codeDiscountKobo(rule({ minSpendKobo: 500_000n }), 450_000n)).toThrow(/at least ₦5,000.00/);
    expect(() => codeDiscountKobo(rule({}), 0n)).toThrow(DiscountCodeError);
  });
  it('checks dates and branches', () => {
    const at = { date: '2026-11-29', locationId: 'L1' };
    expect(codeProblem(rule({ startsOn: '2026-11-01', endsOn: '2026-11-29' }), at)).toBeNull();
    expect(codeProblem(rule({ endsOn: '2026-11-28' }), at)).toMatch(/ended/);
    expect(codeProblem(rule({ startsOn: '2026-12-01' }), at)).toMatch(/starts/);
    expect(codeProblem(rule({ locationIds: ['L2'] }), at)).toMatch(/branch/);
  });
});

describe('pricing a basket with discounts', () => {
  it('shares amounts out exactly', () => {
    expect(shareOut(100n, [100n, 100n, 100n])).toEqual([33n, 33n, 34n]);
    expect(shareOut(100n, [0n, 300n, 0n])).toEqual([0n, 100n, 0n]);
    expect(shareOut(0n, [5n])).toEqual([0n]);
  });

  it('takes the code off the lines it covers, then points off eligible lines, then adds VAT', () => {
    const lines = [
      { amountKobo: 450_000n, vatExempt: true, eligible: true, codeApplies: true },
      { amountKobo: 1_000_000n, vatExempt: false, eligible: true, codeApplies: false },
      { amountKobo: 200_000n, vatExempt: true, eligible: false, codeApplies: true },
    ];
    const b = priceBasket(lines, { codeKobo: 45_000n, pointsKobo: 50_000n });
    expect(b.lines.map((l) => l.discountKobo)).toEqual([45_000n + 14_412n, 35_588n, 0n]);
    expect(b.subtotalKobo).toBe(1_650_000n - 95_000n);
    // VAT only on the device, after its share of the points
    expect(b.vatKobo).toBe(72_331n);
    expect(b.totalKobo).toBe(b.subtotalKobo + b.vatKobo);
    expect(b.pointsRoomKobo).toBe(1_405_000n);
    expect(() => priceBasket(lines, { codeKobo: 0n, pointsKobo: 1_500_000n })).toThrow(/Points/);
  });

  it('earns and spends points by the owner’s rules', () => {
    expect(pointsEarned(562_500n, DEFAULT_LOYALTY)).toBe(56);
    expect(pointsEarned(9_999n, DEFAULT_LOYALTY)).toBe(0);
    expect(maxRedeemablePoints(800, 600_00n, DEFAULT_LOYALTY)).toBe(600);
    expect(maxRedeemablePoints(400, 600_000n, DEFAULT_LOYALTY)).toBe(0);
  });
});

import { saltKey, saltsOf } from './salts.js';
describe('salts', () => {
  it('reads the active ingredients, whatever the order or spelling', () => {
    expect(saltsOf('Artemether + Lumefantrine')).toEqual(['Artemether', 'Lumefantrine']);
    expect(saltKey('Lumefantrine+artemether')).toBe(saltKey('Artemether + Lumefantrine'));
    expect(saltKey('Amoxicillin')).not.toBe(saltKey('Amoxicillin + Clavulanic acid'));
  });
});
