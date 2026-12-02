import { describe, expect, it } from 'vitest';
import { navFor } from './nav';

const labels = (user: { role: string; permissions?: string[] }) =>
  navFor(user).flatMap((g) => g.items.map((i) => i.label));

describe('navFor', () => {
  it('shows the owner the back office, Settings and System', () => {
    expect(labels({ role: 'OWNER' })).toEqual([
      'Dashboard',
      'Till',
      'Sales',
      'Stock',
      'Customers',
      'Online orders',
      'Prescription reviews',
      'Online catalogue',
      'Company',
      'Outlets & warehouses',
      'Integrations',
      'Users',
      'Roles',
      'Diagnostics',
    ]);
  });

  it('hides what a role cannot do, and drops empty groups', () => {
    expect(navFor({ role: 'CASHIER' }).map((g) => g.label)).toEqual(['Back office']);
    expect(labels({ role: 'CASHIER' })).not.toContain('Users');
    expect(labels({ role: 'STOREKEEPER' })).not.toContain('Till');
  });

  it('follows a custom role’s functions, not its built-in role', () => {
    expect(labels({ role: 'CASHIER', permissions: ['till.sell', 'users.manage'] })).toEqual(['Till', 'Users', 'Roles']);
  });

  it('shows nothing to an unknown role', () => {
    expect(navFor({ role: 'NOBODY' })).toEqual([]);
  });
});
