import { z } from 'zod';

export const loginRequestSchema = z.object({
  tenant: z.string().min(2).max(63).regex(/^[a-z0-9-]+$/, 'Use lowercase letters, digits and hyphens'),
  email: z.string().email(),
  password: z.string().min(8).max(200),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

import { roleSchema } from './role.js';
export { roleSchema };

export const sessionUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  fullName: z.string(),
  role: roleSchema,
  locationId: z.string().uuid().nullable(),
  /** The custom role's id, or null for the built-in role's defaults. */
  roleId: z.string().uuid().nullable().optional(),
  /** "Cashier", or the custom role's name. */
  roleName: z.string().optional(),
  /** Functions this user may perform (permission codes); menus are built from these. */
  permissions: z.array(z.string()).optional(),
  /** `currency`: ISO 4217 code all of the tenant's amounts are in (minor units). The rest: Settings (ADR 0012). */
  tenant: z.object({
    id: z.string().uuid(),
    slug: z.string(),
    name: z.string(),
    currency: z.string().length(3),
    taxName: z.string().optional(),
    taxRateBps: z.number().int().optional(),
    /** The tenders the till offers, in order, with the company's names for them. */
    paymentMethods: z.array(z.object({ method: z.string(), label: z.string() })).optional(),
    receipt: z
      .object({
        header: z.string().nullable(),
        footer: z.string().nullable(),
        taxNumber: z.string().nullable(),
        phone: z.string().nullable(),
        address: z.string().nullable(),
      })
      .optional(),
  }),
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
  kind: 'RECEIPT' | 'ADJUSTMENT' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'SALE' | 'ONLINE_SALE';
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

/** A phone number as typed; the server puts it in +234… form. */
export const phoneText = z.string().trim().min(7, 'Enter the phone number').max(24).regex(/^[+\d][\d\s().-]*$/, 'Use digits only, such as 0803 123 4567');
export const customerRefSchema = z.object({
  phone: phoneText,
  /** Needed the first time a phone number is used */
  fullName: z.string().trim().min(2, 'Enter the customer’s name').max(120).optional(),
});
export type CustomerRef = z.infer<typeof customerRefSchema>;
const discountCodeText = z.string().trim().min(3).max(32).transform((c) => c.toUpperCase()).pipe(z.string().regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/, 'Codes use letters, numbers, dashes and underscores'));

export const PAYMENT_METHODS = ['CASH', 'TRANSFER', 'CARD', 'MOBILE_MONEY', 'INSURANCE'] as const;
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
    /** Needed for a prescription-only product, unless the cashier bypasses the warning */
    prescriptionId: uuid.optional(),
    /** Sell a prescription-only product without a prescription on file; the sale keeps the mark */
    bypassPrescription: z.boolean().optional(),
    /** Why it was sold without one (optional) */
    bypassReason: z.string().trim().max(200).optional(),
  }).refine((l) => !(l.bypassPrescription && l.prescriptionId), 'Attach a prescription or bypass it, not both')).min(1, 'Add at least one product').max(100).refine(uniqueProducts, 'Each product can appear only once'),
  /** Who is buying, by phone number. Leave out for a walk-in. */
  customer: customerRefSchema.optional(),
  /** A discount code typed or scanned at the till */
  discountCode: discountCodeText.optional(),
  /** Loyalty points the customer chose to spend */
  redeemPoints: z.number().int().positive().max(10_000_000).optional(),
  payments: z.array(z.object({
    method: z.enum(PAYMENT_METHODS),
    amountKobo: kobo,
    reference: z.string().trim().max(60).optional(),
  })).max(5),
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
  customer: { id: string; phone: string; fullName: string } | null;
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
    /** After discounts, before VAT */
    amountKobo: string;
    vatKobo: string;
    discountKobo: string;
    prescriptionId: string | null;
    prescriptionBypassed: boolean;
    bypassReason: string | null;
  }[];
  payments: { method: PaymentMethod; amountKobo: string; reference: string | null }[];
  /** Before discounts and VAT */
  grossKobo: string;
  discountCode: string | null;
  discountKobo: string;
  pointsRedeemed: number;
  pointsKobo: string;
  pointsEarned: number;
  /** The customer's points after this sale, when there is a customer */
  pointsBalance: number | null;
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
  strength: string | null;
  dosageForm: string;
  manufacturer: string | null;
  description: string | null;
  uses: string | null;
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

// ---- M4b: customers, prescriptions, loyalty and discount codes ----

export const createCustomerSchema = z
  .object({
    phone: phoneText,
    fullName: z.string().trim().min(2, 'Enter the customer’s name').max(120).optional(),
    /** First and last name (ACR-07); either these or fullName */
    firstName: z.string().trim().min(1).max(60).optional(),
    lastName: z.string().trim().max(60).optional(),
    email: z.string().trim().email().max(160).optional().or(z.literal('').transform(() => undefined)),
  })
  .refine((c) => !!c.fullName || !!c.firstName, { message: 'Enter the customer’s name', path: ['fullName'] });
export type CreateCustomerRequest = z.input<typeof createCustomerSchema>;

export const updateCustomerSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  email: z.string().trim().email().max(160).nullable().optional().or(z.literal('').transform(() => null)),
});
export type UpdateCustomerRequest = z.input<typeof updateCustomerSchema>;

export const adjustPointsSchema = z.object({
  points: z.number().int().min(-1_000_000).max(1_000_000).refine((p) => p !== 0, 'Points cannot be zero'),
  note: z.string().trim().min(3, 'Say why').max(200),
});
export type AdjustPointsRequest = z.infer<typeof adjustPointsSchema>;

/** A prescription on file that can still be used. */
export interface PrescriptionDto {
  id: string;
  kind: 'UPLOAD' | 'OVERRIDE';
  prescriber: string | null;
  facility: string | null;
  issuedOn: string | null;
  validUntil: string;
  productIds: string[];
  productNames: string[];
  overrideReason: string | null;
  approvedByName: string;
  recordedByName: string;
  locationName: string;
  hasFile: boolean;
  fileMime: string | null;
  createdAt: string;
}

export interface CustomerDto {
  id: string;
  phone: string;
  fullName: string;
  firstName: string;
  lastName: string;
  email: string | null;
  createdAt: string;
  pointsBalance: number;
  visits: number;
  spentKobo: string;
  lastVisit: string | null;
}

/** What the till gets back when it looks up a phone number. */
export interface CustomerLookupDto extends CustomerDto {
  /** Prescriptions still valid today */
  prescriptions: PrescriptionDto[];
}

export interface CustomerDetailDto extends CustomerDto {
  firstLocationName: string | null;
  sales: (SaleSummaryDto & {
    lines: {
      productId: string; productName: string; quantity: number; unitName: string; packSize: number; batchNumber: string | null;
      prescriptionOnly: boolean; prescriptionBypassed: boolean; bypassReason: string | null;
    }[];
    discountKobo: string; pointsKobo: string; pointsEarned: number; pointsRedeemed: number; discountCode: string | null;
  })[];
  prescriptions: PrescriptionDto[];
  points: { id: string; kind: 'EARN' | 'REDEEM' | 'ADJUST'; points: number; note: string | null; saleId: string | null; saleNumber: string | null; byName: string; at: string }[];
}

export const loyaltySettingsSchema = z.object({
  earnEveryKobo: kobo.refine((k) => BigInt(k) > 0n, 'Must be more than zero'),
  pointValueKobo: kobo.refine((k) => BigInt(k) > 0n, 'Must be more than zero'),
  minRedeemPoints: z.number().int().min(0).max(1_000_000),
  prescriptionItemsEligible: z.boolean(),
});
export type LoyaltySettingsDto = z.infer<typeof loyaltySettingsSchema>;

export const PRESCRIPTION_MIME = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export const PRESCRIPTION_MAX_BYTES = 10 * 1024 * 1024;

export const createPrescriptionSchema = z.object({
  /** Made by the till, so sending it twice stores it once */
  id: uuid,
  locationId: uuid,
  customer: customerRefSchema,
  kind: z.enum(['UPLOAD', 'OVERRIDE']),
  prescriber: z.string().trim().max(120).optional(),
  facility: z.string().trim().max(160).optional(),
  issuedOn: isoDate.optional(),
  validUntil: isoDate,
  productIds: z.array(uuid).min(1, 'Choose the products it covers').max(50),
  overrideReason: z.string().trim().max(300).optional(),
  /** A pharmacist other than the person signed in checks it with their password. Leave out when a pharmacist is signed in. */
  approval: z.object({ pharmacistId: uuid, password: z.string().min(1).max(200) }).optional(),
}).refine((p) => p.kind !== 'OVERRIDE' || (p.overrideReason ?? '').length >= 10, { message: 'Write why the sale goes ahead without a prescription (at least 10 characters)', path: ['overrideReason'] });
export type CreatePrescriptionRequest = z.infer<typeof createPrescriptionSchema>;

export interface PharmacistDto {
  id: string;
  fullName: string;
  locationId: string | null;
  locationName: string | null;
}

const optionalDate = isoDate.nullable().optional().or(z.literal('').transform(() => null));
export const discountCodeSchema = z.object({
  code: discountCodeText,
  description: z.string().trim().max(120).optional().or(z.literal('').transform(() => undefined)),
  kind: z.enum(['PERCENT', 'FIXED']),
  /** For PERCENT: 1000 = 10% */
  percentBps: z.number().int().min(1).max(10_000).nullable().optional(),
  amountKobo: kobo.nullable().optional(),
  maxDiscountKobo: kobo.nullable().optional(),
  minSpendKobo: kobo.default('0'),
  startsOn: optionalDate,
  endsOn: optionalDate,
  maxUses: z.number().int().positive().max(10_000_000).nullable().optional(),
  maxUsesPerCustomer: z.number().int().positive().max(10_000).nullable().optional(),
  locationIds: z.array(uuid).max(200).default([]),
  productIds: z.array(uuid).max(500).default([]),
})
  .refine((c) => (c.kind === 'PERCENT' ? !!c.percentBps : !!c.amountKobo && BigInt(c.amountKobo) > 0n), { message: 'Give the percent or the naira amount off', path: ['kind'] })
  .refine((c) => !c.startsOn || !c.endsOn || c.startsOn <= c.endsOn, { message: 'The end date is before the start date', path: ['endsOn'] });
export type CreateDiscountCodeRequest = z.input<typeof discountCodeSchema>;

export const bulkDiscountCodesSchema = z.object({ codes: z.array(discountCodeSchema).min(1).max(500) });
export type BulkDiscountCodesRequest = z.input<typeof bulkDiscountCodesSchema>;

export const updateDiscountCodeSchema = z.object({ active: z.boolean().optional(), endsOn: optionalDate });
export type UpdateDiscountCodeRequest = z.input<typeof updateDiscountCodeSchema>;

/** A discount code, as the till needs it to work out the discount. */
export interface TillDiscountCodeDto {
  id: string;
  code: string;
  description: string | null;
  kind: 'PERCENT' | 'FIXED';
  percentBps: number | null;
  amountKobo: string | null;
  maxDiscountKobo: string | null;
  minSpendKobo: string;
  startsOn: string | null;
  endsOn: string | null;
  locationIds: string[];
  productIds: string[];
  /** Has a total or per-customer limit, so the server must check it: needs a connection */
  limited: boolean;
  maxUsesPerCustomer: number | null;
}

export interface DiscountCodeDto extends TillDiscountCodeDto {
  active: boolean;
  maxUses: number | null;
  uses: number;
  discountGivenKobo: string;
  createdAt: string;
  createdByName: string;
}

/** Can this code be used now, on this sale, by this customer? */
export interface DiscountCheckDto {
  ok: boolean;
  problem: string | null;
  code: TillDiscountCodeDto | null;
  usesLeft: number | null;
}

/** What the till needs for loyalty, cached for offline use. */
export interface TillLoyaltyDto extends LoyaltySettingsDto {
  codes: TillDiscountCodeDto[];
}

// ---- Products and spreadsheet import ----

const yesNo = z.boolean();
/** An optional text field: blank means not given. */
const optText = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), t.optional());
export const createProductSchema = z.object({
  /** Left out: the next PX-0000 number */
  sku: optText(z.string().trim().max(40).regex(/^[A-Za-z0-9._-]*$/, 'Use letters, numbers, dots and dashes')),
  name: z.string().trim().min(2, 'Give the product a name').max(160),
  genericName: z.string().trim().min(2, 'Give the generic name').max(160),
  strength: optText(z.string().trim().max(60)),
  dosageForm: z.string().trim().min(2, 'Give the form, such as Tablet').max(60),
  category: z.string().trim().min(2, 'Give a category').max(60),
  manufacturer: optText(z.string().trim().max(120)),
  nafdacNumber: optText(z.string().trim().max(40)),
  barcode: optText(z.string().trim().max(40).regex(/^[0-9A-Za-z-]*$/, 'A barcode is digits and letters only')),
  /** The smallest unit sold: tablet, bottle, tube */
  unitName: z.string().trim().min(2, 'Give the unit, such as tablet').max(30),
  packSize: z.number().int().min(1).max(10_000),
  packPriceKobo: kobo,
  packCostKobo: kobo,
  sellLooseUnits: yesNo,
  vatExempt: yesNo,
  prescriptionOnly: yesNo,
  /** Low stock below this many base units at a location */
  reorderLevel: z.number().int().min(0).max(10_000_000).default(0),
  /** General characteristics */
  description: optText(z.string().trim().max(800)),
  /** Major uses */
  uses: optText(z.string().trim().max(500)),
});
export type CreateProductRequest = z.input<typeof createProductSchema>;

export interface ProductCreatedDto {
  productId: string;
  sku: string;
  name: string;
}

/** One spreadsheet row, as text, keyed by the column name in the header row. */
export const stockImportSchema = z.object({
  rows: z.array(z.record(z.string().max(40), z.string().max(300))).min(1, 'The file has no rows').max(3000, 'Import at most 3,000 rows at a time'),
  /** Check everything and report, but change nothing */
  dryRun: z.boolean(),
});
export type StockImportRequest = z.infer<typeof stockImportSchema>;

export interface StockImportResultDto {
  ok: boolean;
  dryRun: boolean;
  /** Spreadsheet row numbers, counting the header as row 1 */
  errors: { row: number; message: string }[];
  newProducts: number;
  existingProducts: number;
  stockLines: number;
  /** By location name */
  units: { locationName: string; lines: number; valueKobo: string }[];
}

/** The import's columns, for the template and the help text. Money is in naira. */
export const STOCK_IMPORT_COLUMNS = [
  ['sku', 'Your product code. Matches an existing product; left empty, a new one gets the next PX- number'],
  ['barcode', 'Matches an existing product if there is no SKU'],
  ['name', 'Product name, with strength: Amoxil 500mg. Matches an existing product if there is no SKU or barcode'],
  ['generic_name', 'New products: Amoxicillin'],
  ['strength', 'Optional: 500mg'],
  ['dosage_form', 'New products: Tablet, Capsule, Syrup…'],
  ['category', 'New products: Antibiotic, Antimalarial…'],
  ['manufacturer', 'Optional'],
  ['nafdac_number', 'Optional'],
  ['unit', 'New products: the smallest unit sold, such as tablet'],
  ['pack_size', 'New products: units in one pack'],
  ['pack_price', 'New products: selling price of one pack, naira'],
  ['pack_cost', 'New products: cost of one pack, naira'],
  ['prescription_only', 'yes or no (default no)'],
  ['sell_loose', 'Sell single units out of a pack: yes or no (default no)'],
  ['vat_exempt', 'yes or no (default yes: most medicines are exempt)'],
  ['reorder_level_packs', 'Optional: low stock below this many packs'],
  ['description', 'Optional: general characteristics, shown when staff hover over the product'],
  ['uses', 'Optional: major uses'],
  ['location', 'Where the stock is: Central Warehouse, Ikeja Branch… Leave empty to add the product with no stock'],
  ['batch', 'Batch number from the carton'],
  ['expiry', 'Expiry date: YYYY-MM-DD or DD/MM/YYYY'],
  ['packs', 'Whole packs'],
  ['loose_units', 'Optional: extra single units'],
] as const;

const blankToNull = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), t.nullable().optional());
export const updateProductInfoSchema = z.object({
  description: blankToNull(z.string().trim().max(800)),
  uses: blankToNull(z.string().trim().max(500)),
  manufacturer: blankToNull(z.string().trim().max(120)),
});
export type UpdateProductInfoRequest = z.input<typeof updateProductInfoSchema>;

/** Another product with the same active ingredients, in stock. */
export interface SimilarProductDto {
  productId: string;
  name: string;
  manufacturer: string | null;
  strength: string | null;
  dosageForm: string;
  packSize: number;
  unitName: string;
  packPriceKobo: string;
  /** Unexpired units on hand: at the location asked for, or everywhere */
  onHand: number;
}

/** What staff see when they hover over a product. */
export interface ProductInfoDto {
  productId: string;
  name: string;
  genericName: string;
  /** The active ingredients, from the generic name */
  salts: string[];
  strength: string | null;
  dosageForm: string;
  category: string;
  manufacturer: string | null;
  description: string | null;
  uses: string | null;
  prescriptionOnly: boolean;
  packSize: number;
  unitName: string;
  packPriceKobo: string;
  similar: SimilarProductDto[];
}

export * from './api.js';
export * from './permissions.js';
export * from './events.js';
export * from './identity.js';
export * from './purchasing.js';
export * from './commerce.js';
export * from './integrations.js';
export * from './shop.js';
