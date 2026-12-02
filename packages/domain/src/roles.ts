/** INVESTOR is a read-only seat for board members and investors: it can look at everything and change nothing. */
export const ROLES = [
  'OWNER',
  'PHARMACIST',
  'STOREKEEPER',
  'CASHIER',
  'INVESTOR',
  // ACR-07: credit and payments; wholesale accounts and approvals; deliveries
  'ACCOUNTANT',
  'COMMERCIAL_MANAGER',
  'COURIER',
] as const;
export type Role = (typeof ROLES)[number];

export const LOCATION_KINDS = ['WAREHOUSE', 'BRANCH'] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];

/** Roles that work at one branch and must have a home location. The rest see every branch. */
export const BRANCH_ROLES: readonly Role[] = ['PHARMACIST', 'STOREKEEPER', 'CASHIER'];
export const needsHomeLocation = (role: Role) => BRANCH_ROLES.includes(role);
