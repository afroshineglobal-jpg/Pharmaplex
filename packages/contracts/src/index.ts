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
  /** Stock at cost, in kobo, as a decimal string */
  stockValueKobo: z.string(),
  expiringSoonCount: z.number().int(),
  lowStockCount: z.number().int(),
});
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;

// ---- M1: stock ----

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const ADJUSTMENT_REASONS = ['DAMAGED', 'EXPIRED', 'COUNT_CORRECTION', 'RETURNED_BY_CUSTOMER', 'OTHER'] as const;

export const receiveStockSchema = z.object({
  locationId: uuid,
  productId: uuid,
  batchNumber: z.string().trim().min(1).max(40),
  expiryDate: isoDate,
  /** Base units (tablets, bottles...) */
  quantity: z.number().int().positive().max(10_000_000),
  note: z.string().max(200).optional(),
});
export type ReceiveStockRequest = z.infer<typeof receiveStockSchema>;

export const adjustStockSchema = z.object({
  locationId: uuid,
  batchId: uuid,
  /** Signed base units */
  quantity: z.number().int().refine((q) => q !== 0, 'Quantity cannot be zero'),
  reason: z.enum(ADJUSTMENT_REASONS),
  note: z.string().max(200).optional(),
});
export type AdjustStockRequest = z.infer<typeof adjustStockSchema>;

export const transferStockSchema = z
  .object({
    fromLocationId: uuid,
    toLocationId: uuid,
    productId: uuid,
    quantity: z.number().int().positive().max(10_000_000),
    note: z.string().max(200).optional(),
  })
  .refine((t) => t.fromLocationId !== t.toLocationId, { message: 'Choose two different locations', path: ['toLocationId'] });
export type TransferStockRequest = z.infer<typeof transferStockSchema>;

export interface LocationDto {
  id: string;
  name: string;
  kind: 'WAREHOUSE' | 'BRANCH';
  city: string;
}

export interface StockRowDto {
  productId: string;
  sku: string;
  name: string;
  genericName: string;
  category: string;
  unitName: string;
  packSize: number;
  packPriceKobo: string;
  reorderLevel: number;
  onHand: number;
  nearestExpiry: string | null;
  batchCount: number;
}

export interface BatchStockDto {
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  locationId: string;
  locationName: string;
  quantity: number;
}

export interface ProductStockDto {
  product: StockRowDto;
  batches: BatchStockDto[];
}

export interface MovementDto {
  id: string;
  kind: 'RECEIPT' | 'ADJUSTMENT' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'SALE';
  quantity: number;
  locationName: string;
  reason: string | null;
  note: string | null;
  reference: string | null;
  userName: string;
  createdAt: string;
}

export interface BatchHistoryDto {
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  productName: string;
  unitName: string;
  movements: MovementDto[];
}

export interface TransferResultDto {
  reference: string;
  picks: { batchId: string; batchNumber: string; expiryDate: string; quantity: number }[];
}

export interface ExpiringBatchDto {
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  daysLeft: number;
  productId: string;
  productName: string;
  unitName: string;
  packSize: number;
  locationId: string;
  locationName: string;
  quantity: number;
  /** Cost value at risk, in kobo */
  valueKobo: string;
}
