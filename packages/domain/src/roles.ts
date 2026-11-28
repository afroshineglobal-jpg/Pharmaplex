/** INVESTOR is a read-only seat for board members and investors: it can look at everything and change nothing. */
export const ROLES = ['OWNER', 'PHARMACIST', 'STOREKEEPER', 'CASHIER', 'INVESTOR'] as const;
export type Role = (typeof ROLES)[number];

export const LOCATION_KINDS = ['WAREHOUSE', 'BRANCH'] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];
