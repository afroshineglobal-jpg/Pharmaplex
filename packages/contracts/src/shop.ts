// The online shop (P6 retail commerce, ADR 0015): what a shopper sees and
// sends, and the online orders staff work through.

import { z } from 'zod';
import { type drugClassSchema, saveAddressSchema } from './commerce.js';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

// Catalogue -----------------------------------------------------------------

export interface ShopProduct {
  id: string;
  name: string;
  genericName: string;
  strength: string | null;
  dosageForm: string;
  category: string;
  manufacturer: string | null;
  unitName: string;
  packSize: number;
  packPriceKobo: string;
  drugClass: z.infer<typeof drugClassSchema>;
  needsPrescription: boolean;
  /** Some branch has a pack to sell now */
  inStock: boolean;
  description: string | null;
  uses: string | null;
  /** Photos, main one first (GET /shop/:tenant/images/:id); empty when the shop draws the pack */
  imageIds: string[];
}

export interface ShopBranch {
  id: string;
  name: string;
  city: string;
  address: string | null;
  phone: string | null;
  openingHours: string | null;
  geoLat: number | null;
  geoLng: number | null;
}

export interface ShopInfo {
  tenant: string;
  name: string;
  currency: string;
  taxName: string;
  taxRateBps: number;
  rxMode: 'STRICT' | 'SEMI_STRICT' | 'BYPASS_ALLOWED';
  phone: string | null;
  categories: string[];
  branches: ShopBranch[];
  /** The ways to pay that are switched on */
  payment: { accountId: string; label: string; provider: string; instructions: string | null }[];
}

// Signing in ----------------------------------------------------------------

export const shopSignInSchema = z.object({ phone: z.string().trim().min(7).max(20) });
export type ShopSignIn = z.infer<typeof shopSignInSchema>;

export const shopVerifySchema = z.object({
  challengeId: z.string().uuid(),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  /** Needed the first time a phone number signs in */
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  email: z
    .string()
    .trim()
    .email()
    .max(160)
    .optional()
    .or(z.literal('').transform(() => undefined)),
});
export type ShopVerify = z.input<typeof shopVerifySchema>;

export interface ShopCustomer {
  id: string;
  phone: string;
  firstName: string;
  lastName: string;
  email: string | null;
}

export interface ShopSession {
  token: string;
  expiresAt: string;
  customer: ShopCustomer;
}

export const shopProfileSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().max(60).default(''),
  email: z
    .string()
    .trim()
    .email()
    .max(160)
    .nullish()
    .or(z.literal('').transform(() => null)),
});
export type ShopProfile = z.input<typeof shopProfileSchema>;

export { saveAddressSchema as shopAddressSchema };

// Checkout ------------------------------------------------------------------

const basketLines = z
  .array(z.object({ productId: z.string().uuid(), packs: z.number().int().min(1).max(500) }))
  .min(1, 'Your cart is empty')
  .max(50)
  .refine((l) => new Set(l.map((x) => x.productId)).size === l.length, 'Each product once');

export const shopQuoteSchema = z
  .object({
    lines: basketLines,
    fulfilment: z.enum(['DELIVERY', 'PICKUP']),
    addressId: z.string().uuid().optional(),
    locationId: z.string().uuid().optional(),
  })
  .refine((q) => (q.fulfilment === 'DELIVERY' ? !!q.addressId : !!q.locationId), {
    message: 'Choose a delivery address or a branch to collect from',
    path: ['fulfilment'],
  });
export type ShopQuoteRequest = z.infer<typeof shopQuoteSchema>;

export type RxRequirementCode = 'NONE' | 'APPROVED_BEFORE_DISPATCH' | 'REVIEW_AFTER' | 'REASON_REQUIRED';

export interface QuoteLine {
  productId: string;
  name: string;
  packs: number;
  unitPriceKobo: string;
  amountKobo: string;
  taxKobo: string;
  drugClass: z.infer<typeof drugClassSchema>;
  rxRequirement: RxRequirementCode;
}

export interface ShopQuote {
  lines: QuoteLine[];
  subtotalKobo: string;
  taxKobo: string;
  deliveryFeeKobo: string;
  totalKobo: string;
  /** The branch that fills the order: the one chosen, or the nearest with everything */
  location: { id: string; name: string; distanceKm: number | null };
}

export const placeOrderSchema = z.intersection(
  shopQuoteSchema,
  z.object({
    /** productId → uploaded prescription */
    prescriptions: z.record(z.string().uuid(), z.string().uuid()).default({}),
    /** productId → why there is no prescription (bypass mode only) */
    bypassReasons: z.record(z.string().uuid(), z.string().trim().min(3).max(300)).default({}),
    paymentAccountId: z.string().uuid(),
    /** Where the payment gateway sends the shopper back; {order} becomes the order id */
    returnUrl: z.string().url().max(500),
    note: optionalText(300),
  }),
);
export type PlaceOrder = z.input<typeof placeOrderSchema>;

// Orders --------------------------------------------------------------------

export const orderStatusSchema = z.enum([
  'PENDING_PAYMENT',
  'PENDING_RX',
  'CONFIRMED',
  'PICKING',
  'READY',
  'OUT_FOR_DELIVERY',
  'COMPLETED',
  'CANCELLED',
  'REJECTED',
]);
export type OrderStatusCode = z.infer<typeof orderStatusSchema>;

export interface OrderLineDto {
  id: string;
  productId: string;
  name: string;
  packs: number;
  quantity: number;
  unitPriceKobo: string;
  amountKobo: string;
  taxKobo: string;
  drugClass: string;
  rxRequirement: RxRequirementCode;
  bypassReason: string | null;
  review: { id: string; timing: string; status: string; note: string | null; uploadId: string | null } | null;
}

export interface OrderDto {
  id: string;
  number: string;
  status: OrderStatusCode;
  fulfilment: 'DELIVERY' | 'PICKUP';
  location: { id: string; name: string; address: string | null; phone: string | null };
  address: Record<string, unknown> | null;
  customer: { id: string; name: string; phone: string };
  lines: OrderLineDto[];
  subtotalKobo: string;
  taxKobo: string;
  deliveryFeeKobo: string;
  totalKobo: string;
  currency: string;
  rxState: string;
  paymentStatus: string;
  payment: { provider: string; label: string; instructions: string | null; checkoutUrl: string | null } | null;
  note: string | null;
  /** Staff only; always null in the shop */
  staffNote?: string | null;
  cancelReason: string | null;
  placedAt: string;
  paidAt: string | null;
  history: { status: OrderStatusCode; note: string | null; at: string }[];
}

/** What staff can move an order to next. */
export const advanceOrderSchema = z.object({
  to: z.enum(['PICKING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED']),
  note: optionalText(300),
});
export type AdvanceOrder = z.input<typeof advanceOrderSchema>;

export const cancelOrderSchema = z.object({ reason: z.string().trim().min(3).max(300) });
export type CancelOrder = z.infer<typeof cancelOrderSchema>;

export const reviewDecisionSchema = z.object({
  approve: z.boolean(),
  note: optionalText(300),
});
export type ReviewDecision = z.input<typeof reviewDecisionSchema>;

export interface RxQueueItem {
  reviewId: string;
  orderId: string;
  orderNumber: string;
  orderStatus: OrderStatusCode;
  timing: 'BEFORE_DISPATCH' | 'AFTER_DISPATCH';
  product: string;
  drugClass: string;
  packs: number;
  customer: { name: string; phone: string };
  uploadId: string | null;
  bypassReason: string | null;
  createdAt: string;
}
