export const ROLES = ['OWNER', 'PHARMACIST', 'STOREKEEPER', 'CASHIER'] as const;
export type Role = (typeof ROLES)[number];

export const LOCATION_KINDS = ['WAREHOUSE', 'BRANCH'] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];
