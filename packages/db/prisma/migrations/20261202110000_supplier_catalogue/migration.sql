-- Each supplier's own price list, and the owner's score for a supplier (ADR 0011).
-- Delivery performance is worked out from purchase orders and goods received
-- notes, so it has no table of its own.

-- CreateTable
CREATE TABLE "supplier_prices" (
    "tenant_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "pack_cost_kobo" BIGINT NOT NULL,
    "min_packs" INTEGER NOT NULL DEFAULT 1,
    "lead_time_days" INTEGER,
    "supplier_sku" TEXT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_prices_pkey" PRIMARY KEY ("supplier_id","product_id")
);

-- CreateIndex
CREATE INDEX "supplier_prices_tenant_id_product_id_idx" ON "supplier_prices"("tenant_id", "product_id");

-- AddForeignKey
ALTER TABLE "supplier_prices" ADD CONSTRAINT "supplier_prices_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_prices" ADD CONSTRAINT "supplier_prices_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_prices" ADD CONSTRAINT "supplier_prices_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE supplier_prices ADD CONSTRAINT supplier_prices_positive
  CHECK (pack_cost_kobo > 0 AND min_packs >= 1 AND (lead_time_days IS NULL OR lead_time_days >= 0));

-- AlterTable: the owner's own score of a supplier, 1 to 5 stars, with a note.
ALTER TABLE "suppliers" ADD COLUMN "owner_rating" SMALLINT, ADD COLUMN "rating_note" TEXT;
ALTER TABLE suppliers ADD CONSTRAINT suppliers_owner_rating_range CHECK (owner_rating IS NULL OR owner_rating BETWEEN 1 AND 5);

GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_prices TO pharmaplex_app;

-- Tenant isolation
ALTER TABLE supplier_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON supplier_prices
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
