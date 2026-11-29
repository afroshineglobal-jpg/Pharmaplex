import { describe, expect, it } from 'vitest';
import { navFor } from './nav';

const labels = (role: string) => navFor(role).flatMap((g) => g.items.map((i) => i.label));

describe('navFor', () => {
  it('shows the owner the back office and System', () => {
    expect(labels('OWNER')).toEqual(['Dashboard', 'Till', 'Sales', 'Stock', 'Customers', 'Diagnostics']);
  });

  it('hides permission-guarded items and empty groups from other roles', () => {
    const cashier = navFor('CASHIER');
    expect(cashier.map((g) => g.label)).toEqual(['Back office']);
    expect(labels('CASHIER')).not.toContain('Diagnostics');
    expect(labels('STOREKEEPER')).not.toContain('Till');
  });

  it('shows nothing to an unknown role', () => {
    expect(navFor('NOBODY')).toEqual([]);
  });
});
