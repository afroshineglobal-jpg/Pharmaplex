import { describe, expect, it } from 'vitest';
import { parseCodesCsv } from './DiscountCodesPage';

describe('discount codes CSV', () => {
  it('reads percent and naira codes, with quoted descriptions', () => {
    const r = parseCodesCsv('﻿code,description,type,value,max_discount,min_spend,starts,ends,max_uses,max_uses_per_customer\r\n'
      + 'save10,"10% off, up to N2,000",percent,10,2000,,,,,1\r\n'
      + 'SAVE500,N500 off,naira,500,,"5,000",2026-12-01,2026-12-31,100,\r\n');
    expect(r).toEqual({ codes: [
      { code: 'save10', description: '10% off, up to N2,000', kind: 'PERCENT', percentBps: 1000, amountKobo: null, maxDiscountKobo: '200000', minSpendKobo: '0', startsOn: null, endsOn: null, maxUses: null, maxUsesPerCustomer: 1 },
      { code: 'SAVE500', description: 'N500 off', kind: 'FIXED', percentBps: null, amountKobo: '50000', maxDiscountKobo: null, minSpendKobo: '500000', startsOn: '2026-12-01', endsOn: '2026-12-31', maxUses: 100, maxUsesPerCustomer: null },
    ] });
  });
  it('names the row with a problem', () => {
    expect(parseCodesCsv('code,type,value\nA1B,discount,5')).toEqual({ problem: 'Row 2: type must be "percent" or "amount"' });
    expect(parseCodesCsv('code,type,value\nA1B,percent,0')).toEqual({ problem: 'Row 2: value must be a number above zero' });
    expect(parseCodesCsv('code,value\nA1B,5')).toEqual({ problem: 'The header row needs a "type" column' });
  });
});
