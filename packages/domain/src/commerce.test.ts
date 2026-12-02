import { describe, expect, it } from 'vitest';
import {
  availableToSell,
  canMoveReservation,
  distanceKm,
  holdsStock,
  isListed,
  joinName,
  rxGate,
  rxRequirement,
  splitName,
} from './commerce.js';

const product = { active: true, salesChannel: 'BOTH' as const, visibleOnline: true, visibleWholesale: false };

describe('listing', () => {
  it('lists a product only where its channel allows it and it is switched on', () => {
    expect(isListed(product, 'RETAIL')).toBe(true);
    expect(isListed(product, 'WHOLESALE')).toBe(false);
    expect(isListed({ ...product, visibleWholesale: true, salesChannel: 'RETAIL' }, 'WHOLESALE')).toBe(false);
    expect(isListed({ ...product, salesChannel: 'INTERNAL_ONLY' }, 'RETAIL')).toBe(false);
    expect(isListed({ ...product, active: false }, 'RETAIL')).toBe(false);
  });
});

describe('online prescriptions', () => {
  it('maps class and mode to what a line needs', () => {
    expect(rxRequirement('OTC', 'STRICT')).toBe('NONE');
    expect(rxRequirement('POM', 'STRICT')).toBe('APPROVED_BEFORE_DISPATCH');
    expect(rxRequirement('POM', 'SEMI_STRICT')).toBe('REVIEW_AFTER');
    expect(rxRequirement('POM', 'BYPASS_ALLOWED')).toBe('REASON_REQUIRED');
  });
  it('never lets a controlled line bypass a pharmacist', () => {
    for (const mode of ['STRICT', 'SEMI_STRICT', 'BYPASS_ALLOWED'] as const) {
      expect(rxRequirement('NARCOTIC', mode)).toBe('APPROVED_BEFORE_DISPATCH');
    }
    expect(rxGate([{ drugClass: 'CONTROLLED', bypassReason: 'urgent' }], 'BYPASS_ALLOWED').state).toBe('BLOCKED');
  });
  it('gates an order', () => {
    expect(rxGate([{ drugClass: 'OTC' }], 'STRICT')).toEqual({ state: 'CLEAR', reviewAfter: false });
    expect(rxGate([{ drugClass: 'OTC' }, { drugClass: 'POM', attached: true }], 'STRICT')).toEqual({
      state: 'PENDING_RX',
      lines: [1],
    });
    expect(rxGate([{ drugClass: 'POM' }], 'STRICT').state).toBe('BLOCKED');
    // SEMI_STRICT does not wait
    expect(rxGate([{ drugClass: 'POM', attached: true }], 'SEMI_STRICT')).toEqual({
      state: 'CLEAR',
      reviewAfter: true,
    });
    expect(rxGate([{ drugClass: 'POM' }], 'SEMI_STRICT').state).toBe('BLOCKED');
    expect(rxGate([{ drugClass: 'POM', bypassReason: 'repeat' }], 'BYPASS_ALLOWED')).toEqual({
      state: 'CLEAR',
      reviewAfter: true,
    });
    expect(rxGate([{ drugClass: 'POM', bypassReason: ' ' }], 'BYPASS_ALLOWED').state).toBe('BLOCKED');
  });
});

describe('reservations', () => {
  it('moves only forward', () => {
    expect(canMoveReservation('HELD', 'FIRM')).toBe(true);
    expect(canMoveReservation('FIRM', 'EXPIRED')).toBe(false);
    expect(canMoveReservation('RELEASED', 'HELD')).toBe(false);
  });
  it('counts held stock until it expires, and firm stock always', () => {
    const now = new Date('2026-12-04T10:00:00Z');
    expect(holdsStock('HELD', new Date('2026-12-04T10:05:00Z'), now)).toBe(true);
    expect(holdsStock('HELD', new Date('2026-12-04T09:59:00Z'), now)).toBe(false);
    expect(holdsStock('FIRM', null, now)).toBe(true);
    expect(holdsStock('CONSUMED', null, now)).toBe(false);
    expect(availableToSell(10, 12)).toBe(0);
  });
});

describe('names and distance', () => {
  it('splits and joins names', () => {
    expect(splitName('  Mary  Ann Smith ')).toEqual({ firstName: 'Mary', lastName: 'Ann Smith' });
    expect(splitName('Cher')).toEqual({ firstName: 'Cher', lastName: '' });
    expect(joinName(' Thomas ', 'Bennett')).toBe('Thomas Bennett');
  });
  it('measures straight-line distance', () => {
    // Ikeja to Lekki, about 28 km
    const d = distanceKm({ lat: 6.6018, lng: 3.3515 }, { lat: 6.4698, lng: 3.5852 });
    expect(d).toBeGreaterThan(25);
    expect(d).toBeLessThan(31);
  });
});
