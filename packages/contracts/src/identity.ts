// Settings, users and roles (ADR 0010): what the owner manages in Settings.

import { z } from 'zod';
import { roleSchema } from './role.js';
import { ALL_PERMISSIONS, type Permission } from './permissions.js';

/** Currencies the owner can pick; keep in step with CURRENCIES in @pharmaplex/domain. */
export const currencyCodeSchema = z.enum(['USD', 'NGN', 'EUR', 'GBP', 'GHS', 'KES', 'ZAR']);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const PAYMENT_METHOD_CODES = ['CASH', 'TRANSFER', 'CARD', 'MOBILE_MONEY', 'INSURANCE'] as const;

export const paymentMethodSettingSchema = z.object({
  method: z.enum(PAYMENT_METHOD_CODES),
  label: z.string().trim().min(2).max(30),
  enabled: z.boolean(),
});
export type PaymentMethodSetting = z.infer<typeof paymentMethodSettingSchema>;

/** Company settings (ADR 0010, 0012): name, currency, contact, tax and receipts, and the till's tenders. */
export const settingsSchema = z.object({
  name: z.string().trim().min(2).max(120),
  currency: currencyCodeSchema,
  country: z
    .string()
    .trim()
    .length(2)
    .transform((c) => c.toUpperCase()),
  phone: optionalText(40),
  email: optionalText(120),
  address: optionalText(200),
  taxName: z.string().trim().min(2).max(30),
  /** Basis points: 750 = 7.5%. */
  taxRateBps: z.number().int().min(0).max(5000),
  taxNumber: optionalText(60),
  receiptHeader: optionalText(300),
  receiptFooter: optionalText(300),
  paymentMethods: z
    .array(paymentMethodSettingSchema)
    .length(PAYMENT_METHOD_CODES.length)
    .refine((list) => new Set(list.map((m) => m.method)).size === list.length, 'Each method once')
    .refine((list) => list.some((m) => m.enabled), 'Switch on at least one payment method'),
});
export type Settings = z.infer<typeof settingsSchema>;
export type SettingsInput = z.input<typeof settingsSchema>;

/** An outlet or warehouse as Settings shows it. */
export const locationAdminSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  kind: z.enum(['BRANCH', 'WAREHOUSE']),
  city: z.string(),
  address: z.string().nullable(),
  phone: z.string().nullable(),
  openingHours: z.string().nullable(),
  /** On the map, for the nearest-branch rule (P6) */
  geoLat: z.number().nullable(),
  geoLng: z.number().nullable(),
  suppliedById: z.string().uuid().nullable(),
  suppliedByName: z.string().nullable(),
  active: z.boolean(),
  userCount: z.number().int(),
  /** Units of stock on hand. */
  stockUnits: z.number().int(),
});
export type LocationAdmin = z.infer<typeof locationAdminSchema>;

export const saveLocationSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    kind: z.enum(['BRANCH', 'WAREHOUSE']),
    city: z.string().trim().min(2).max(80),
    address: optionalText(200),
    phone: optionalText(40),
    openingHours: optionalText(120),
    geoLat: z.number().min(-90).max(90).nullish(),
    geoLng: z.number().min(-180).max(180).nullish(),
    suppliedById: z
      .string()
      .uuid()
      .nullish()
      .transform((v) => v ?? null),
    active: z.boolean().default(true),
  })
  .refine((l) => (l.geoLat == null) === (l.geoLng == null), {
    message: 'Give both latitude and longitude',
    path: ['geoLng'],
  });
export type SaveLocation = z.input<typeof saveLocationSchema>;

export const categoryDtoSchema = z.object({ name: z.string(), productCount: z.number().int() });
export type CategoryDto = z.infer<typeof categoryDtoSchema>;

export const categoryNameSchema = z.string().trim().min(2).max(60);
export const createCategorySchema = z.object({ name: categoryNameSchema });
/** Rename `from` to `to`; when `to` already exists the two are merged. */
export const renameCategorySchema = z.object({ from: categoryNameSchema, to: categoryNameSchema });
export type RenameCategory = z.infer<typeof renameCategorySchema>;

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
  .refine((r) => /^builtin:[A-Z_]+$/.test(r) || z.string().uuid().safeParse(r).success, {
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
