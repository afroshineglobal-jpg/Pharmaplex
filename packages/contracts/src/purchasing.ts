// Supplier price catalogues, ratings and comparing suppliers for a purchase order (ADR 0011).

import { z } from 'zod';

const minor = z.string().regex(/^\d+$/, 'An amount in cents');

/** One product in a supplier's catalogue. Amounts are minor units of the tenant's currency, as strings. */
export const catalogueItemSchema = z.object({
  productId: z.string().uuid(),
  sku: z.string(),
  name: z.string(),
  packSize: z.number().int(),
  unitName: z.string(),
  packCostKobo: minor,
  minPacks: z.number().int(),
  leadTimeDays: z.number().int().nullable(),
  supplierSku: z.string().nullable(),
  /** The product's usual cost, for comparison. */
  usualCostKobo: minor,
  /** The cheapest price for this product across all suppliers' catalogues. */
  bestPriceKobo: minor,
  updatedAt: z.string(),
});
export type CatalogueItem = z.infer<typeof catalogueItemSchema>;

export const saveCatalogueItemSchema = z.object({
  packCostKobo: minor.refine((v) => BigInt(v) > 0n, 'Enter a price above zero'),
  minPacks: z.number().int().min(1).max(100_000).default(1),
  leadTimeDays: z.number().int().min(0).max(365).nullish(),
  supplierSku: z.string().trim().max(60).nullish(),
});
export type SaveCatalogueItem = z.input<typeof saveCatalogueItemSchema>;

export const supplierRatingSchema = z.object({
  stars: z.number().int().min(1).max(5).nullable(),
  note: z.string().trim().max(300).nullish(),
});
export type SupplierRating = z.infer<typeof supplierRatingSchema>;

/** How a supplier has performed, worked out from orders and deliveries, plus the owner's own stars. */
export const supplierScorecardSchema = z.object({
  supplierId: z.string().uuid(),
  name: z.string(),
  city: z.string(),
  leadTimeDays: z.number().int(),
  paymentTermsDays: z.number().int(),
  /** Orders delivered, counted for on-time. */
  deliveries: z.number().int(),
  /** Share of deliveries that arrived by the expected date, 0–100; null with no deliveries. */
  onTimePercent: z.number().nullable(),
  /** Packs delivered out of packs ordered on orders that are due, 0–100. */
  fillRatePercent: z.number().nullable(),
  /** Their prices against the cheapest catalogue price for the same products: 100 = always cheapest. */
  priceIndex: z.number().nullable(),
  ownerStars: z.number().int().nullable(),
  ownerNote: z.string().nullable(),
  /** Overall rating, 0–5, from the parts above that are known. */
  score: z.number().nullable(),
  catalogueSize: z.number().int(),
});
export type SupplierScorecard = z.infer<typeof supplierScorecardSchema>;

/** Suppliers side by side for a set of products, for choosing who gets a purchase order. */
export const supplierComparisonSchema = z.object({
  usualCostKobo: z.record(z.string(), minor),
  suppliers: z.array(
    supplierScorecardSchema.extend({
      prices: z.record(
        z.string(),
        z.object({ packCostKobo: minor, minPacks: z.number().int(), leadTimeDays: z.number().int().nullable() }),
      ),
    }),
  ),
});
export type SupplierComparison = z.infer<typeof supplierComparisonSchema>;
