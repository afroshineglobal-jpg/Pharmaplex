import { z } from 'zod';

export const loginRequestSchema = z.object({
  tenant: z.string().min(2).max(63).regex(/^[a-z0-9-]+$/, 'Use lowercase letters, digits and hyphens'),
  email: z.string().email(),
  password: z.string().min(8).max(200),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const roleSchema = z.enum(['OWNER', 'PHARMACIST', 'STOREKEEPER', 'CASHIER', 'INVESTOR']);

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
  /** Purchase orders sent and not yet fully received */
  openOrderCount: z.number().int(),
  /** Cost of what is still to arrive on open orders, in kobo */
  onOrderValueKobo: z.string(),
  /** Today in Lagos time */
  todaySalesKobo: z.string(),
  todaySalesCount: z.number().int(),
  todayByLocation: z.array(z.object({ locationId: z.string().uuid(), name: z.string(), salesKobo: z.string(), count: z.number().int() })),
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
  packCostKobo: string;
  reorderLevel: number;
  onHand: number;
  nearestExpiry: string | null;
  batchCount: number;
  /** Home shelf at the location asked for (null for all locations, or when not set) */
  shelfCode: string | null;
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
  /** Where the product is kept, per location that has a home shelf for it */
  placements: { locationId: string; shelfId: string; shelfCode: string; rack: string }[];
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

// ---- M2: procurement ----

const kobo = z.string().regex(/^\d{1,15}$/, 'Amount in kobo, digits only');

export const createSupplierSchema = z.object({
  name: z.string().trim().min(2).max(120),
  contactName: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().email().optional().or(z.literal('').transform(() => undefined)),
  address: z.string().trim().max(200).optional(),
  city: z.string().trim().min(2).max(80),
  paymentTermsDays: z.number().int().min(0).max(365).default(30),
  leadTimeDays: z.number().int().min(0).max(180).default(3),
});
export type CreateSupplierRequest = z.input<typeof createSupplierSchema>;

export interface SupplierDto {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string;
  paymentTermsDays: number;
  leadTimeDays: number;
  productCount: number;
  openOrderCount: number;
}

const orderLineSchema = z.object({
  productId: uuid,
  packs: z.number().int().positive().max(100_000),
  /** Defaults to the product's usual pack cost */
  packCostKobo: kobo.optional(),
});

const uniqueProducts = (lines: { productId: string }[]) => new Set(lines.map((l) => l.productId)).size === lines.length;

export const createPurchaseOrderSchema = z.object({
  supplierId: uuid,
  locationId: uuid,
  expectedDate: isoDate.optional(),
  note: z.string().max(500).optional(),
  lines: z.array(orderLineSchema).min(1, 'Add at least one product').max(300)
    .refine(uniqueProducts, 'Each product can appear only once'),
});
export type CreatePurchaseOrderRequest = z.infer<typeof createPurchaseOrderSchema>;

export const updatePurchaseOrderSchema = z.object({
  expectedDate: isoDate.nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  lines: z.array(orderLineSchema).min(1, 'Add at least one product').max(300)
    .refine(uniqueProducts, 'Each product can appear only once').optional(),
});
export type UpdatePurchaseOrderRequest = z.infer<typeof updatePurchaseOrderSchema>;

export const ordersFromSuggestionsSchema = z.object({
  locationId: uuid,
  items: z.array(z.object({ productId: uuid, packs: z.number().int().positive().max(100_000) })).min(1).max(500)
    .refine(uniqueProducts, 'Each product can appear only once'),
});
export type OrdersFromSuggestionsRequest = z.infer<typeof ordersFromSuggestionsSchema>;

export const receiveGoodsSchema = z.object({
  supplierInvoice: z.string().trim().max(60).optional(),
  note: z.string().max(500).optional(),
  lines: z.array(z.object({
    lineId: uuid,
    batchNumber: z.string().trim().min(1).max(40),
    expiryDate: isoDate,
    packs: z.number().int().positive().max(100_000),
  })).min(1, 'Enter at least one batch received').max(300),
});
export type ReceiveGoodsRequest = z.infer<typeof receiveGoodsSchema>;

export type PurchaseOrderStatus = 'DRAFT' | 'SENT' | 'PARTLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';

export interface PurchaseOrderSummaryDto {
  id: string;
  number: string;
  status: PurchaseOrderStatus;
  supplierId: string;
  supplierName: string;
  locationId: string;
  locationName: string;
  expectedDate: string | null;
  lineCount: number;
  totalKobo: string;
  /** 0-100, by packs */
  receivedPercent: number;
  createdAt: string;
  sentAt: string | null;
}

export interface PurchaseOrderLineDto {
  id: string;
  productId: string;
  sku: string;
  name: string;
  packSize: number;
  unitName: string;
  orderedPacks: number;
  receivedPacks: number;
  packCostKobo: string;
  lineTotalKobo: string;
  /** Home shelf at the order's location, to put the goods away */
  shelfCode: string | null;
}

export interface GoodsReceiptDto {
  id: string;
  number: string;
  createdAt: string;
  receivedByName: string;
  supplierInvoice: string | null;
  note: string | null;
  lines: { productName: string; batchId: string; batchNumber: string; expiryDate: string; packs: number }[];
}

export interface PurchaseOrderDto extends PurchaseOrderSummaryDto {
  note: string | null;
  createdByName: string;
  supplier: SupplierDto;
  locationCity: string;
  lines: PurchaseOrderLineDto[];
  receipts: GoodsReceiptDto[];
}

export interface ReorderSuggestionDto {
  productId: string;
  sku: string;
  name: string;
  category: string;
  packSize: number;
  unitName: string;
  /** Unexpired base units on hand at the location */
  onHand: number;
  /** Base units on open orders to the location */
  onOrder: number;
  reorderLevel: number;
  suggestedPacks: number;
  packCostKobo: string;
  supplierId: string | null;
  supplierName: string | null;
}

// ---- M3: sales ----

export const PAYMENT_METHODS = ['CASH', 'TRANSFER', 'CARD'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const createSaleSchema = z.object({
  /** Made by the till, so sending the same sale twice stores it once */
  id: uuid,
  locationId: uuid,
  /** When the sale happened at the till; defaults to now */
  soldAt: z.string().datetime({ offset: true }).optional(),
  /** Rung up while the till was offline and sent when it reconnected */
  offline: z.boolean().optional(),
  /** The shift the till was in when the sale was rung up */
  shiftId: uuid.optional(),
  lines: z.array(z.object({
    productId: uuid,
    /** Base units (tablets, bottles...) */
    quantity: z.number().int().positive().max(100_000),
  })).min(1, 'Add at least one product').max(100).refine(uniqueProducts, 'Each product can appear only once'),
  payments: z.array(z.object({
    method: z.enum(PAYMENT_METHODS),
    amountKobo: kobo,
    reference: z.string().trim().max(60).optional(),
  })).min(1, 'Add a payment').max(5),
});
export type CreateSaleRequest = z.infer<typeof createSaleSchema>;

export interface SaleSummaryDto {
  id: string;
  number: string;
  shiftId: string | null;
  madeOffline: boolean;
  source: 'POS' | 'IMPORT';
  locationId: string;
  locationName: string;
  cashierName: string;
  soldAt: string;
  itemCount: number;
  totalKobo: string;
  methods: PaymentMethod[];
}

export interface SaleDto extends SaleSummaryDto {
  subtotalKobo: string;
  vatKobo: string;
  changeKobo: string;
  lines: {
    productId: string;
    productName: string;
    unitName: string;
    packSize: number;
    batchId: string | null;
    batchNumber: string | null;
    expiryDate: string | null;
    quantity: number;
    amountKobo: string;
    vatKobo: string;
  }[];
  payments: { method: PaymentMethod; amountKobo: string; reference: string | null }[];
}

export interface SalesReportDto {
  from: string;
  to: string;
  locations: { id: string; name: string }[];
  /** One entry per day, oldest first; salesKobo per location id */
  days: { date: string; salesKobo: Record<string, string>; count: number }[];
  totals: { salesKobo: string; costKobo: string; count: number; averageBasketKobo: string };
  /** The same number of days just before, for comparison */
  previous: { salesKobo: string; count: number };
  topProducts: { productId: string; name: string; salesKobo: string; quantity: number; unitName: string; packSize: number }[];
  paymentMix: { method: PaymentMethod; amountKobo: string }[];
  byLocation: { locationId: string; name: string; salesKobo: string; costKobo: string; count: number }[];
}

/** Server-sent event pushed to open dashboards */
export interface LiveEvent {
  type: 'sale.created' | 'stock.changed' | 'order.changed';
  locationId?: string;
  at: string;
}

// ---- M4: till and shifts ----

export const openShiftSchema = z.object({ locationId: uuid, openingFloatKobo: kobo });
export type OpenShiftRequest = z.infer<typeof openShiftSchema>;

export const closeShiftSchema = z.object({ countedCashKobo: kobo, note: z.string().max(300).optional() });
export type CloseShiftRequest = z.infer<typeof closeShiftSchema>;

export interface ShiftDto {
  id: string;
  locationId: string;
  locationName: string;
  cashierName: string;
  openedAt: string;
  closedAt: string | null;
  openingFloatKobo: string;
  salesCount: number;
  salesKobo: string;
  /** Money kept, by method (cash net of change) */
  byMethod: { method: PaymentMethod; amountKobo: string }[];
  /** Float plus cash kept */
  expectedCashKobo: string;
  countedCashKobo: string | null;
  /** Counted less expected: negative means cash is missing */
  differenceKobo: string | null;
  note: string | null;
}

/** What the till needs to sell a product at one location. */
export interface TillProductDto {
  productId: string;
  sku: string;
  name: string;
  genericName: string;
  barcode: string | null;
  category: string;
  unitName: string;
  packSize: number;
  packPriceKobo: string;
  packCostKobo: string;
  sellLooseUnits: boolean;
  vatExempt: boolean;
  prescriptionOnly: boolean;
  /** Unexpired base units on hand here */
  onHand: number;
  /** Where it is kept here: "A-2" */
  shelfCode: string | null;
}

// ---- M6: investor overview ----

export interface InvestorOverviewDto {
  asOf: string;
  tenantName: string;
  headline: {
    /** Last 30 days, VAT included */
    revenue30Kobo: string;
    revenuePrev30Kobo: string;
    /** Last 30 days against the 30 before, in percent; null without history */
    growthPct: number | null;
    /** Last 30 days times 12 */
    annualRunRateKobo: string;
    /** (sales before VAT less cost of goods) over sales before VAT, last 90 days */
    grossMarginPct: number;
    transactions30: number;
    averageBasketKobo: string;
    branches: number;
    activeProducts: number;
    customersServed90: number;
    offlineSales: number;
  };
  locations: { id: string; name: string }[];
  /** 13 weeks, oldest first; each ends on the day shown */
  weeks: { end: string; salesKobo: Record<string, string> }[];
  branches: {
    locationId: string; name: string; revenue30Kobo: string; growthPct: number | null; grossMarginPct: number;
    transactions30: number; averageBasketKobo: string; stockValueKobo: string;
  }[];
  /** Last 90 days by product category, largest first, the tail folded into "Other" */
  categories: { category: string; salesKobo: string; grossMarginPct: number }[];
  stock: {
    valueAtCostKobo: string;
    valueAtRetailKobo: string;
    /** At cost, expiring within 90 days */
    atRiskKobo: string;
    expiredKobo: string;
    /** How many days the stock lasts at the last 30 days' pace */
    coverDays: number | null;
    turnsPerYear: number | null;
  };
}

// ---- Racks and shelves ----

const shelfCode = z.string().trim().min(1, 'Give the shelf a code, such as A-2').max(20).regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/, 'Use letters, numbers, dashes and dots');
export const createShelfSchema = z.object({
  locationId: uuid,
  code: shelfCode,
  rack: z.string().trim().min(1, 'Name the rack or area, such as Rack A').max(40),
  label: z.string().trim().max(60).optional(),
});
export type CreateShelfRequest = z.infer<typeof createShelfSchema>;

export const setPlacementSchema = z.object({ locationId: uuid, shelfId: uuid.nullable() });
export type SetPlacementRequest = z.infer<typeof setPlacementSchema>;

export interface ShelfDto {
  id: string;
  locationId: string;
  code: string;
  rack: string;
  label: string | null;
  productCount: number;
  /** Products kept here with nothing on hand at this location */
  emptyCount: number;
}

export interface ShelfDetailDto extends ShelfDto {
  locationName: string;
  products: { productId: string; name: string; sku: string; barcode: string | null; category: string; unitName: string; packSize: number; packPriceKobo: string; onHand: number }[];
}
