// Commerce foundations (ACR-07, ADR 0013): the online catalogue, base price
// lists, online prescription modes, stock reservations, addresses and
// one-time codes.

import { z } from 'zod';

const minor = z.string().regex(/^\d+$/, 'An amount in cents');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const salesChannelSchema = z.enum(['RETAIL', 'WHOLESALE', 'BOTH', 'INTERNAL_ONLY']);
export const onlineChannelSchema = z.enum(['RETAIL', 'WHOLESALE']);
export const drugClassSchema = z.enum(['OTC', 'POM', 'CONTROLLED', 'NARCOTIC', 'PSYCHOTROPIC']);
export const rxModeSchema = z.enum(['STRICT', 'SEMI_STRICT', 'BYPASS_ALLOWED']);
export type OnlineChannelCode = z.infer<typeof onlineChannelSchema>;

// Catalogue -----------------------------------------------------------------

export const productVisibilitySchema = z
  .object({
    salesChannel: salesChannelSchema,
    visibleOnline: z.boolean(),
    visibleWholesale: z.boolean(),
    drugClass: drugClassSchema,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type ProductVisibility = z.infer<typeof productVisibilitySchema>;

/** The same change for many products at once (ticked rows on the catalogue page). */
export const bulkVisibilitySchema = z.object({
  productIds: z.array(z.string().uuid()).min(1).max(500),
  change: productVisibilitySchema,
});
export type BulkVisibility = z.infer<typeof bulkVisibilitySchema>;

export interface CatalogueRow {
  id: string;
  sku: string;
  name: string;
  category: string;
  active: boolean;
  salesChannel: z.infer<typeof salesChannelSchema>;
  visibleOnline: boolean;
  visibleWholesale: boolean;
  drugClass: z.infer<typeof drugClassSchema>;
  /** The till's pack price */
  packPriceKobo: string;
  /** Online retail price: the base list's entry, or null when it sells at the pack price */
  retailPriceKobo: string | null;
  wholesalePriceKobo: string | null;
  wholesaleMinPacks: number | null;
  /** Listed on each channel now (active, allowed, switched on) */
  listedRetail: boolean;
  listedWholesale: boolean;
  /** The main photo, if any */
  imageId: string | null;
}

/** A product photo (ADR 0016). */
export interface ProductImageDto {
  id: string;
  position: number;
  mime: string;
  sizeBytes: number;
  createdAt: string;
}

export const PRODUCT_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const PRODUCT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PRODUCT_IMAGE_MAX_COUNT = 8;

export const savePriceSchema = z.object({
  packPriceKobo: minor.refine((v) => BigInt(v) > 0n, 'Enter a price above zero'),
  minPacks: z.number().int().min(1).max(100_000).default(1),
});
export type SavePrice = z.input<typeof savePriceSchema>;

/** What a channel charges for a product now. */
export interface ChannelPrice {
  productId: string;
  channel: OnlineChannelCode;
  packPriceKobo: string;
  minPacks: number;
  /** BASE_LIST: from the channel's base price list; PACK_PRICE: the till's price */
  source: 'BASE_LIST' | 'PACK_PRICE';
}

// Online selling settings ---------------------------------------------------

export const commerceSettingsSchema = z.object({
  onlineRxMode: rxModeSchema,
  wholesaleRxMode: rxModeSchema,
  reservationHoldMinutes: z.number().int().min(1).max(1440),
});
export type CommerceSettings = z.infer<typeof commerceSettingsSchema>;

// Reservations --------------------------------------------------------------

export const reservationStateSchema = z.enum(['HELD', 'FIRM', 'CONSUMED', 'RELEASED', 'EXPIRED']);
export const releaseReasonSchema = z.enum(['CANCELLED', 'GATE_FAILED', 'PAYMENT_TIMEOUT', 'RECALL', 'REALLOCATED']);

export const holdStockSchema = z.object({
  locationId: z.string().uuid(),
  sourceType: z.enum(['ORDER', 'CART', 'MANUAL']).default('MANUAL'),
  sourceRef: z.string().trim().min(1).max(80),
  lines: z
    .array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(1_000_000) }))
    .min(1)
    .max(200)
    .refine((l) => new Set(l.map((x) => x.productId)).size === l.length, 'Each product once'),
  /** Defaults to the company's hold time */
  holdMinutes: z.number().int().min(1).max(1440).optional(),
  /** Paid or approved already: hold with no expiry */
  firm: z.boolean().default(false),
  note: optionalText(200),
});
export type HoldStock = z.input<typeof holdStockSchema>;

export const releaseStockSchema = z.object({ reason: releaseReasonSchema.default('CANCELLED') });
export type ReleaseStock = z.input<typeof releaseStockSchema>;

export interface ReservationDto {
  id: string;
  locationId: string;
  locationName: string;
  sourceType: string;
  sourceRef: string;
  state: z.infer<typeof reservationStateSchema>;
  expiresAt: string | null;
  releasedReason: string | null;
  note: string | null;
  createdAt: string;
  lines: { productId: string; productName: string; quantity: number }[];
}

export interface AvailabilityRow {
  productId: string;
  locationId: string;
  onHand: number;
  reserved: number;
  available: number;
}

// Addresses -----------------------------------------------------------------

export const addressPurposeSchema = z.enum(['HOME', 'OFFICE', 'BRANCH', 'WAREHOUSE', 'TEMPORARY']);

export const saveAddressSchema = z
  .object({
    purpose: addressPurposeSchema.default('HOME'),
    label: optionalText(60),
    line1: z.string().trim().min(3, 'Enter the street address').max(160),
    line2: optionalText(160),
    area: optionalText(80),
    lga: optionalText(80),
    state: z.string().trim().min(2, 'Enter the state').max(80),
    landmark: optionalText(160),
    geoLat: z.number().min(-90).max(90).nullish(),
    geoLng: z.number().min(-180).max(180).nullish(),
    contactName: optionalText(120),
    contactPhone: optionalText(40),
    isDefault: z.boolean().default(false),
    validUntil: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullish(),
  })
  .refine((a) => (a.geoLat == null) === (a.geoLng == null), {
    message: 'Give both latitude and longitude',
    path: ['geoLng'],
  })
  .refine((a) => a.purpose !== 'TEMPORARY' || !!a.validUntil, {
    message: 'A temporary address needs an end date',
    path: ['validUntil'],
  });
export type SaveAddress = z.input<typeof saveAddressSchema>;

export interface AddressDto {
  id: string;
  purpose: z.infer<typeof addressPurposeSchema>;
  label: string | null;
  line1: string;
  line2: string | null;
  area: string | null;
  lga: string | null;
  state: string;
  landmark: string | null;
  geoLat: number | null;
  geoLng: number | null;
  contactName: string | null;
  contactPhone: string | null;
  isDefault: boolean;
  validUntil: string | null;
}

// One-time codes ------------------------------------------------------------

export const otpPurposeSchema = z.enum(['SIGN_UP', 'SIGN_IN', 'CHECKOUT', 'ORDER_PICKUP']);

export const requestOtpSchema = z.object({
  tenant: z.string().trim().min(2).max(60),
  phone: z.string().trim().min(7).max(20),
  purpose: otpPurposeSchema,
});
export type RequestOtp = z.infer<typeof requestOtpSchema>;

export const verifyOtpSchema = z.object({
  tenant: z.string().trim().min(2).max(60),
  challengeId: z.string().uuid(),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});
export type VerifyOtp = z.infer<typeof verifyOtpSchema>;

export interface OtpRequested {
  challengeId: string;
  expiresAt: string;
  /** Only outside production, until an SMS provider is set up */
  devCode?: string;
}

export interface OtpVerified {
  phone: string;
  purpose: z.infer<typeof otpPurposeSchema>;
  /** The customer with this phone, if they have shopped before */
  customerId: string | null;
}
