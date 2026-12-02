import { z } from 'zod';

/** The built-in roles. The owner's own roles (Settings) each work like one of these. */
export const roleSchema = z.enum([
  'OWNER',
  'PHARMACIST',
  'STOREKEEPER',
  'CASHIER',
  'INVESTOR',
  'ACCOUNTANT',
  'COMMERCIAL_MANAGER',
  'COURIER',
]);
