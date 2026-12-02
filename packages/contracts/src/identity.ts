// Settings, users and roles (ADR 0010): what the owner manages in Settings.

import { z } from 'zod';
import { roleSchema } from './role.js';
import { ALL_PERMISSIONS, type Permission } from './permissions.js';

/** Currencies the owner can pick; keep in step with CURRENCIES in @pharmaplex/domain. */
export const currencyCodeSchema = z.enum(['USD', 'NGN', 'EUR', 'GBP', 'GHS', 'KES', 'ZAR']);

export const settingsSchema = z.object({
  name: z.string().trim().min(2).max(120),
  currency: currencyCodeSchema,
  country: z
    .string()
    .trim()
    .length(2)
    .transform((c) => c.toUpperCase()),
});
export type Settings = z.infer<typeof settingsSchema>;

export const permissionSchema = z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]]);

/** A role as Settings lists it: the five built-in roles (id "builtin:CASHIER") and the owner's own. */
export const roleDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  baseRole: roleSchema,
  permissions: z.array(z.string()),
  builtIn: z.boolean(),
  userCount: z.number().int(),
});
export type RoleDto = z.infer<typeof roleDtoSchema>;

export const saveRoleSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(200).nullish(),
  baseRole: roleSchema,
  permissions: z.array(permissionSchema).max(ALL_PERMISSIONS.length),
});
export type SaveRole = z.infer<typeof saveRoleSchema>;

export const userDtoSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  fullName: z.string(),
  role: roleSchema,
  roleId: z.string().uuid().nullable(),
  roleName: z.string(),
  locationId: z.string().uuid().nullable(),
  locationName: z.string().nullable(),
  active: z.boolean(),
  createdAt: z.string(),
});
export type UserDto = z.infer<typeof userDtoSchema>;

/** Either a built-in role ("builtin:CASHIER") or a custom role's id. */
export const roleRefSchema = z
  .string()
  .refine((r) => /^builtin:[A-Z]+$/.test(r) || z.string().uuid().safeParse(r).success, {
    message: 'Choose a role',
  });

export const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  fullName: z.string().trim().min(2).max(120),
  password: z.string().min(8, 'At least 8 characters').max(200),
  role: roleRefSchema,
  locationId: z.string().uuid().nullable(),
});
export type CreateUser = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    role: roleRefSchema,
    locationId: z.string().uuid().nullable(),
    active: z.boolean(),
    password: z.string().min(8, 'At least 8 characters').max(200),
  })
  .partial();
export type UpdateUser = z.infer<typeof updateUserSchema>;
