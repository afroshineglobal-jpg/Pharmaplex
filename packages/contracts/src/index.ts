import { z } from 'zod';

export const loginRequestSchema = z.object({
  tenant: z.string().min(2).max(63).regex(/^[a-z0-9-]+$/, 'Use lowercase letters, digits and hyphens'),
  email: z.string().email(),
  password: z.string().min(8).max(200),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const roleSchema = z.enum(['OWNER', 'PHARMACIST', 'STOREKEEPER', 'CASHIER']);

export const sessionUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  fullName: z.string(),
  role: roleSchema,
  locationId: z.string().uuid().nullable(),
  tenant: z.object({ id: z.string().uuid(), slug: z.string(), name: z.string() }),
});
export type SessionUser = z.infer<typeof sessionUserSchema>;

export const loginResponseSchema = z.object({
  accessToken: z.string(),
  user: sessionUserSchema,
});
export type LoginResponse = z.infer<typeof loginResponseSchema>;

export const dashboardSummarySchema = z.object({
  tenantName: z.string(),
  locations: z.array(
    z.object({ id: z.string().uuid(), name: z.string(), kind: z.enum(['WAREHOUSE', 'BRANCH']), city: z.string() }),
  ),
  productCount: z.number().int(),
  userCount: z.number().int(),
});
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;
