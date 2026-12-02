-- Company setup in Settings (ADR 0012): outlets and warehouses, tax and
-- receipts, product categories, payment methods.

-- Payment methods: two more tenders. Each company switches them on in Settings.
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'MOBILE_MONEY';
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'INSURANCE';

-- Tax, receipt and contact details, and the till's tenders, per company.
ALTER TABLE "tenants"
  ADD COLUMN "tax_name" TEXT NOT NULL DEFAULT 'VAT',
  ADD COLUMN "tax_rate_bps" INTEGER NOT NULL DEFAULT 750,
  ADD COLUMN "tax_number" TEXT,
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "email" TEXT,
  ADD COLUMN "address" TEXT,
  ADD COLUMN "receipt_header" TEXT,
  ADD COLUMN "receipt_footer" TEXT,
  ADD COLUMN "payment_methods" JSONB NOT NULL DEFAULT '[{"method":"CASH","label":"Cash","enabled":true},{"method":"TRANSFER","label":"Bank transfer","enabled":true},{"method":"CARD","label":"Card","enabled":true},{"method":"MOBILE_MONEY","label":"Mobile money","enabled":false},{"method":"INSURANCE","label":"Insurance","enabled":false}]';
ALTER TABLE tenants ADD CONSTRAINT tenants_tax_rate_range CHECK (tax_rate_bps BETWEEN 0 AND 5000);
GRANT UPDATE (tax_name, tax_rate_bps, tax_number, phone, email, address, receipt_header, receipt_footer, payment_methods)
  ON tenants TO pharmaplex_app;

-- Outlets and warehouses: contact, opening hours, the warehouse that supplies
-- an outlet, and closing a location without losing its history.
ALTER TABLE "locations"
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "opening_hours" TEXT,
  ADD COLUMN "supplied_by_id" UUID,
  ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "locations" ADD CONSTRAINT "locations_supplied_by_id_fkey" FOREIGN KEY ("supplied_by_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE locations ADD CONSTRAINT locations_not_own_supplier CHECK (supplied_by_id IS NULL OR supplied_by_id <> id);
ALTER TABLE locations ADD CONSTRAINT locations_name_not_blank CHECK (btrim(name) <> '');

-- Product categories as a managed list. Products keep the category name.
CREATE TABLE "product_categories" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "product_categories_tenant_id_name_key" ON "product_categories"("tenant_id", "name");
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE product_categories ADD CONSTRAINT product_categories_name_not_blank CHECK (btrim(name) <> '');

-- Every category already used by a product joins the list.
INSERT INTO product_categories (id, tenant_id, name)
SELECT gen_random_uuid(), tenant_id, category FROM products GROUP BY tenant_id, category
ON CONFLICT DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON product_categories TO pharmaplex_app;
ALTER TABLE product_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON product_categories
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
