import { defaultPermissions, type Permission } from '@pharmaplex/contracts';
import {
  Activity,
  Boxes,
  ClipboardCheck,
  Globe,
  LayoutDashboard,
  Package,
  Plug,
  type LucideIcon,
  Receipt,
  Settings,
  Shield,
  Store,
  Ship,
  ShoppingCart,
  Users,
  UserCog,
} from 'lucide-react';
import { IMPORTS_PREVIEW } from '../features/imports-preview/data';

export interface NavItem {
  label: string;
  icon: LucideIcon;
  /** A route of the new shell, for example "/system/diagnostics". */
  to?: string;
  /** A page of the existing back office, for example "#/stock". */
  href?: string;
  /** The function a user needs to see this item (ADR 0010). */
  permission: Permission;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** The sidebar. New features add their entry here with the function that guards them. */
export const NAV: NavGroup[] = [
  {
    label: 'Back office',
    items: [
      { label: 'Dashboard', icon: LayoutDashboard, href: '#/', permission: 'dashboard.view' },
      { label: 'Till', icon: ShoppingCart, href: '#/till', permission: 'till.sell' },
      { label: 'Sales', icon: Receipt, href: '#/sales', permission: 'sales.view' },
      { label: 'Stock', icon: Boxes, href: '#/stock', permission: 'stock.view' },
      { label: 'Customers', icon: Users, href: '#/customers', permission: 'customers.serve' },
    ],
  },
  ...(IMPORTS_PREVIEW
    ? [
        {
          label: 'Preview',
          items: [{ label: 'Imports', icon: Ship, to: '/system/imports', permission: 'imports.manage' as const }],
        },
      ]
    : []),
  {
    label: 'Online selling',
    items: [
      { label: 'Online orders', icon: Package, to: '/system/online-orders', permission: 'online.orders.manage' },
      { label: 'Prescription reviews', icon: ClipboardCheck, to: '/system/rx-reviews', permission: 'rx.review' },
      { label: 'Online catalogue', icon: Globe, to: '/system/catalogue', permission: 'commerce.catalogue.manage' },
    ],
  },
  {
    label: 'Settings',
    items: [
      { label: 'Company', icon: Settings, to: '/system/settings', permission: 'settings.manage' },
      { label: 'Outlets & warehouses', icon: Store, to: '/system/locations', permission: 'settings.manage' },
      { label: 'Integrations', icon: Plug, to: '/system/integrations', permission: 'integrations.manage' },
      { label: 'Users', icon: UserCog, to: '/system/users', permission: 'users.manage' },
      { label: 'Roles', icon: Shield, to: '/system/roles', permission: 'users.manage' },
    ],
  },
  {
    label: 'System',
    items: [{ label: 'Diagnostics', icon: Activity, to: '/system/diagnostics', permission: 'diagnostics.outbox.read' }],
  },
];

/** The functions of a signed-in user; sessions saved before ADR 0010 fall back to their role's defaults. */
export const permissionsOf = (user: { role: string; permissions?: readonly string[] | null }): readonly string[] =>
  user.permissions ?? defaultPermissions(user.role);

/** The groups and items a user may see. Groups left empty are dropped. The API still checks every call. */
export function navFor(
  user: { role: string; permissions?: readonly string[] | null },
  nav: NavGroup[] = NAV,
): NavGroup[] {
  const held = permissionsOf(user);
  return nav
    .map((group) => ({ ...group, items: group.items.filter((item) => held.includes(item.permission)) }))
    .filter((group) => group.items.length > 0);
}
