import { type Permission, roleCan, type RoleCode } from '@pharmaplex/contracts';
import { Activity, Boxes, LayoutDashboard, type LucideIcon, Receipt, ShoppingCart, Ship, Users } from 'lucide-react';
import { IMPORTS_PREVIEW } from '../features/imports-preview/data';

export interface NavItem {
  label: string;
  icon: LucideIcon;
  /** A route of the new shell, for example "/system/diagnostics". */
  to?: string;
  /** A page of the existing back office, for example "#/stock". */
  href?: string;
  /** Shown only to roles that hold this permission (new features). */
  permission?: Permission;
  /** Shown only to these roles (existing pages, until they move to permissions in P1). */
  roles?: readonly RoleCode[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const BACK_OFFICE_ROLES = ['OWNER', 'PHARMACIST', 'STOREKEEPER', 'CASHIER', 'INVESTOR'] as const;

/** The sidebar. New features add their entry here with the permission that guards them. */
export const NAV: NavGroup[] = [
  {
    label: 'Back office',
    items: [
      { label: 'Dashboard', icon: LayoutDashboard, href: '#/', roles: BACK_OFFICE_ROLES },
      { label: 'Till', icon: ShoppingCart, href: '#/till', roles: ['OWNER', 'PHARMACIST', 'CASHIER'] },
      { label: 'Sales', icon: Receipt, href: '#/sales', roles: BACK_OFFICE_ROLES },
      { label: 'Stock', icon: Boxes, href: '#/stock', roles: BACK_OFFICE_ROLES },
      { label: 'Customers', icon: Users, href: '#/customers', roles: ['OWNER', 'PHARMACIST', 'CASHIER'] },
    ],
  },
  ...(IMPORTS_PREVIEW
    ? [
        {
          label: 'Preview',
          items: [
            {
              label: 'Imports',
              icon: Ship,
              to: '/system/imports',
              roles: ['OWNER', 'PHARMACIST', 'STOREKEEPER'] as const,
            },
          ],
        },
      ]
    : []),
  {
    label: 'System',
    items: [{ label: 'Diagnostics', icon: Activity, to: '/system/diagnostics', permission: 'diagnostics.outbox.read' }],
  },
];

/** The groups and items a role may see. Groups left empty are dropped. The API still checks every call. */
export function navFor(role: string, nav: NavGroup[] = NAV): NavGroup[] {
  return nav
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (item.permission) return roleCan(role, item.permission);
        if (item.roles) return (item.roles as readonly string[]).includes(role);
        return true;
      }),
    }))
    .filter((group) => group.items.length > 0);
}
