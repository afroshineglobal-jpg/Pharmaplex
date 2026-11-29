import { describe, expect, it } from 'vitest';
import { STOCK_IMPORT_COLUMNS } from '@pharmaplex/contracts';
import { splitCsv } from './csv';
import { TEMPLATE } from './StockActions';

describe('stock import template', () => {
  it('has every column, and example values under the right headers', () => {
    const [header, first, second] = TEMPLATE.split('\n').map(splitCsv);
    expect(header).toEqual(STOCK_IMPORT_COLUMNS.map(([c]) => c));
    const row = (r: string[]) => Object.fromEntries(header!.map((h, i) => [h, r[i]]));
    expect(row(first!)).toMatchObject({ name: 'Amoxil 500mg', location: 'Central Warehouse', expiry: '31/12/2027', description: 'Penicillin antibiotic. Ask about penicillin allergy.' });
    expect(row(second!)).toMatchObject({ name: 'Amoxil 500mg', location: 'Ikeja Branch', loose_units: '30' });
  });
});
