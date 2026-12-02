// Functions (permission codes) and which built-in roles hold each one by
// default (implementation architecture, section 10; ADR 0010). Codes are
// "area.thing.action". The API checks them on every route and command; the
// web apps build their menus from the same codes, so a user only sees what
// they can do.
//
// The owner can define custom roles in Settings: a name, a built-in role it
// works like (branch scope, read-only seat) and a list of these functions.

import type { z } from 'zod';
import type { roleSchema } from './role.js';

export type RoleCode = z.infer<typeof roleSchema>;

const ALL_STAFF = [
  'OWNER',
  'PHARMACIST',
  'STOREKEEPER',
  'CASHIER',
  'INVESTOR',
  'ACCOUNTANT',
  'COMMERCIAL_MANAGER',
] as const;
const SERVES_CUSTOMERS = ['OWNER', 'PHARMACIST', 'CASHIER'] as const;
const KEEPS_STOCK = ['OWNER', 'PHARMACIST', 'STOREKEEPER'] as const;

/** Every function, with the built-in roles that hold it by default. */
export const PERMISSIONS = {
  'dashboard.view': ALL_STAFF,
  'till.sell': SERVES_CUSTOMERS,
  'sales.view': ALL_STAFF,
  'customers.serve': SERVES_CUSTOMERS,
  'customers.edit': ['OWNER', 'PHARMACIST'],
  'loyalty.manage': ['OWNER'],
  'discounts.view': ['OWNER', 'PHARMACIST'],
  'discounts.manage': ['OWNER'],
  'stock.view': ['OWNER', 'PHARMACIST', 'STOREKEEPER', 'CASHIER', 'INVESTOR', 'COMMERCIAL_MANAGER'],
  'stock.manage': KEEPS_STOCK,
  'purchasing.view': ['OWNER', 'PHARMACIST', 'STOREKEEPER', 'CASHIER', 'ACCOUNTANT'],
  'purchasing.manage': KEEPS_STOCK,
  'suppliers.manage': ['OWNER', 'PHARMACIST'],
  'imports.manage': KEEPS_STOCK,
  'investor.view': ['OWNER', 'INVESTOR'],
  // Commerce (ACR-07). Functions for P6-P8 are defined now so roles can be set up ahead.
  /** Product visibility per channel, drug class, base price lists */
  'commerce.catalogue.manage': ['OWNER', 'COMMERCIAL_MANAGER'],
  'reservations.view': ['OWNER', 'PHARMACIST', 'STOREKEEPER', 'COMMERCIAL_MANAGER'],
  'reservations.manage': ['OWNER', 'STOREKEEPER', 'COMMERCIAL_MANAGER'],
  /** Review prescriptions on online orders */
  'rx.review': ['OWNER', 'PHARMACIST'],
  'online.orders.manage': ['OWNER', 'PHARMACIST', 'STOREKEEPER'],
  'wholesale.accounts.manage': ['OWNER', 'COMMERCIAL_MANAGER'],
  /** Every wholesale order is approved by the commercial manager */
  'wholesale.orders.approve': ['OWNER', 'COMMERCIAL_MANAGER'],
  'credit.manage': ['OWNER', 'ACCOUNTANT'],
  'payments.reconcile': ['OWNER', 'ACCOUNTANT'],
  'deliveries.manage': ['OWNER', 'STOREKEEPER', 'COMMERCIAL_MANAGER'],
  /** A courier's own deliveries: pick up, deliver, proof, cash on delivery */
  'deliveries.run': ['COURIER'],
  'settings.manage': ['OWNER'],
  /** SMS and payment gateways, and their keys */
  'integrations.manage': ['OWNER'],
  'users.manage': ['OWNER'],
  'demo.reset': ['OWNER'],
  /** Record a diagnostic ping event (checks the command pipeline and outbox end to end). */
  'diagnostics.ping.create': ['OWNER'],
  /** See outbox counts and recent pings. */
  'diagnostics.outbox.read': ['OWNER'],
} as const satisfies Record<string, readonly RoleCode[]>;

export type Permission = keyof typeof PERMISSIONS;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export interface FunctionInfo {
  label: string;
  group: string;
  description: string;
}

/** What the owner sees when ticking functions for a role, grouped as in the menu. */
export const FUNCTION_INFO: Record<Permission, FunctionInfo> = {
  'dashboard.view': {
    group: 'Overview',
    label: 'Dashboard',
    description: 'Sales, stock alerts and expiry at a glance',
  },
  'investor.view': { group: 'Overview', label: 'Investor overview', description: 'Board view of performance' },
  'till.sell': { group: 'Selling', label: 'Use the till', description: 'Sell, open and close shifts' },
  'sales.view': { group: 'Selling', label: 'See sales', description: 'Sales history and reports' },
  'customers.serve': {
    group: 'Customers',
    label: 'Serve customers',
    description: 'Find and add customers, record prescriptions',
  },
  'customers.edit': { group: 'Customers', label: 'Edit customers', description: 'Change customer details' },
  'loyalty.manage': { group: 'Customers', label: 'Loyalty points', description: 'Adjust points and loyalty rules' },
  'discounts.view': { group: 'Customers', label: 'See discount codes', description: 'The discount codes page' },
  'discounts.manage': { group: 'Customers', label: 'Manage discount codes', description: 'Create and change codes' },
  'stock.view': { group: 'Stock', label: 'See stock', description: 'Stock, shelves and expiring items' },
  'stock.manage': {
    group: 'Stock',
    label: 'Manage stock',
    description: 'Receive, adjust, transfer, add products, shelves',
  },
  'purchasing.view': {
    group: 'Purchasing',
    label: 'See purchase orders',
    description: 'Orders, reorder list and suppliers',
  },
  'purchasing.manage': {
    group: 'Purchasing',
    label: 'Create purchase orders',
    description: 'Create, send, cancel and receive orders',
  },
  'suppliers.manage': {
    group: 'Purchasing',
    label: 'Manage suppliers',
    description: 'Suppliers, price catalogues, ratings',
  },
  'imports.manage': { group: 'Purchasing', label: 'Imports', description: 'Import orders from foreign suppliers' },
  'commerce.catalogue.manage': {
    group: 'Online selling',
    label: 'Online catalogue',
    description: 'What is listed online and to wholesale buyers, drug class, base prices',
  },
  'reservations.view': {
    group: 'Online selling',
    label: 'See reservations',
    description: 'Stock held for baskets and orders',
  },
  'reservations.manage': {
    group: 'Online selling',
    label: 'Manage reservations',
    description: 'Hold and release stock by hand',
  },
  'rx.review': {
    group: 'Online selling',
    label: 'Review prescriptions',
    description: 'Approve or reject prescriptions on online orders',
  },
  'online.orders.manage': {
    group: 'Online selling',
    label: 'Online orders',
    description: 'Pick, pack and hand over online orders',
  },
  'wholesale.accounts.manage': {
    group: 'Wholesale',
    label: 'Wholesale accounts',
    description: 'Approve business buyers, their prices and payment terms',
  },
  'wholesale.orders.approve': {
    group: 'Wholesale',
    label: 'Approve wholesale orders',
    description: 'Every wholesale order',
  },
  'credit.manage': {
    group: 'Finance',
    label: 'Credit and invoices',
    description: 'Credit limits, holds, invoices, ageing',
  },
  'payments.reconcile': { group: 'Finance', label: 'Payments', description: 'Match payments to invoices' },
  'deliveries.manage': {
    group: 'Delivery',
    label: 'Manage deliveries',
    description: 'Assign couriers, zones and rates',
  },
  'deliveries.run': {
    group: 'Delivery',
    label: 'Courier',
    description: 'Own deliveries, proof of delivery, cash collected',
  },
  'settings.manage': {
    group: 'Administration',
    label: 'Settings',
    description: 'Company, tax, payments, online selling',
  },
  'integrations.manage': {
    group: 'Administration',
    label: 'Integrations',
    description: 'Connect SMS and payment gateways',
  },
  'users.manage': { group: 'Administration', label: 'Users and roles', description: 'Add users and define roles' },
  'demo.reset': { group: 'Administration', label: 'Reset the demo', description: 'Load the demo data again' },
  'diagnostics.ping.create': {
    group: 'Administration',
    label: 'Diagnostics: send pings',
    description: 'Check the event pipeline',
  },
  'diagnostics.outbox.read': {
    group: 'Administration',
    label: 'Diagnostics: view',
    description: 'Event pipeline status',
  },
};

/** Bump when the map changes, so issued tokens are refreshed (P1). */
export const PERMISSION_MAP_VERSION = 4;

/** The default functions of a built-in role. The owner always holds every function. */
export function defaultPermissions(role: string | null | undefined): Permission[] {
  if (role === 'OWNER') return [...ALL_PERMISSIONS];
  if (!role) return [];
  return ALL_PERMISSIONS.filter((p) => (PERMISSIONS[p] as readonly string[]).includes(role));
}

/** True when `role` holds `permission` by default. Unknown permissions are denied. */
export function roleCan(role: string | null | undefined, permission: string): boolean {
  if (!role) return false;
  const allowed = (PERMISSIONS as Record<string, readonly string[]>)[permission];
  return !!allowed && allowed.includes(role);
}

/** True when a user's function list holds `permission`. */
export const can = (permissions: readonly string[] | null | undefined, permission: Permission): boolean =>
  !!permissions && permissions.includes(permission);
