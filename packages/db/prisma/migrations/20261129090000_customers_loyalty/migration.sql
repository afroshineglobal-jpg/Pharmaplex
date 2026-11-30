-- M4b: customers by phone number, prescriptions, loyalty points and discount codes.

-- CreateEnum
CREATE TYPE "DiscountKind" AS ENUM ('PERCENT', 'FIXED');

-- CreateEnum
CREATE TYPE "PrescriptionKind" AS ENUM ('UPLOAD', 'OVERRIDE');

-- CreateEnum
CREATE TYPE "LoyaltyEntryKind" AS ENUM ('EARN', 'REDEEM', 'ADJUST');

-- AlterTable
ALTER TABLE "sales" ADD COLUMN "customer_id" UUID,
ADD COLUMN "discount_kobo" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN "points_earned" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "points_kobo" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN "points_redeemed" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sale_lines" ADD COLUMN "discount_kobo" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN "prescription_id" UUID;

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "phone" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT,
    "first_location_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_settings" (
    "tenant_id" UUID NOT NULL,
    "earn_every_kobo" BIGINT NOT NULL DEFAULT 10000,
    "point_value_kobo" BIGINT NOT NULL DEFAULT 100,
    "min_redeem_points" INTEGER NOT NULL DEFAULT 500,
    "prescription_items_eligible" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_settings_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "loyalty_entries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "sale_id" UUID,
    "kind" "LoyaltyEntryKind" NOT NULL,
    "points" INTEGER NOT NULL,
    "note" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prescriptions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "kind" "PrescriptionKind" NOT NULL,
    "prescriber" TEXT,
    "facility" TEXT,
    "issued_on" DATE,
    "valid_until" DATE NOT NULL,
    "product_ids" UUID[],
    "override_reason" TEXT,
    "approved_by_id" UUID NOT NULL,
    "recorded_by_id" UUID NOT NULL,
    "file_mime" TEXT,
    "file_size" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prescriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prescription_files" (
    "prescription_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prescription_files_pkey" PRIMARY KEY ("prescription_id")
);

-- CreateTable
CREATE TABLE "discount_codes" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "kind" "DiscountKind" NOT NULL,
    "percent_bps" INTEGER,
    "amount_kobo" BIGINT,
    "max_discount_kobo" BIGINT,
    "min_spend_kobo" BIGINT NOT NULL DEFAULT 0,
    "starts_on" DATE,
    "ends_on" DATE,
    "max_uses" INTEGER,
    "max_uses_per_customer" INTEGER,
    "location_ids" UUID[],
    "product_ids" UUID[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discount_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discount_redemptions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "customer_id" UUID,
    "discount_kobo" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discount_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customers_tenant_id_full_name_idx" ON "customers"("tenant_id", "full_name");

-- CreateIndex
CREATE UNIQUE INDEX "customers_tenant_id_phone_key" ON "customers"("tenant_id", "phone");

-- CreateIndex
CREATE INDEX "loyalty_entries_tenant_id_customer_id_created_at_idx" ON "loyalty_entries"("tenant_id", "customer_id", "created_at");

-- CreateIndex
CREATE INDEX "loyalty_entries_sale_id_idx" ON "loyalty_entries"("sale_id");

-- CreateIndex
CREATE INDEX "prescriptions_tenant_id_customer_id_valid_until_idx" ON "prescriptions"("tenant_id", "customer_id", "valid_until");

-- CreateIndex
CREATE UNIQUE INDEX "discount_codes_tenant_id_code_key" ON "discount_codes"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "discount_redemptions_sale_id_key" ON "discount_redemptions"("sale_id");

-- CreateIndex
CREATE INDEX "discount_redemptions_code_id_customer_id_idx" ON "discount_redemptions"("code_id", "customer_id");

-- CreateIndex
CREATE INDEX "sales_customer_id_sold_at_idx" ON "sales"("customer_id", "sold_at");

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_first_location_id_fkey" FOREIGN KEY ("first_location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_settings" ADD CONSTRAINT "loyalty_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_files" ADD CONSTRAINT "prescription_files_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_files" ADD CONSTRAINT "prescription_files_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_codes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_codes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_code_id_fkey" FOREIGN KEY ("code_id") REFERENCES "discount_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Rules the database enforces itself
ALTER TABLE customers ADD CONSTRAINT customers_phone_format CHECK (phone ~ '^\+[1-9][0-9]{7,14}$');
ALTER TABLE customers ADD CONSTRAINT customers_name_not_blank CHECK (btrim(full_name) <> '');
ALTER TABLE loyalty_settings ADD CONSTRAINT loyalty_settings_positive
  CHECK (earn_every_kobo > 0 AND point_value_kobo > 0 AND min_redeem_points >= 0);
ALTER TABLE loyalty_entries ADD CONSTRAINT loyalty_entries_points_sign
  CHECK ((kind = 'EARN' AND points > 0) OR (kind = 'REDEEM' AND points < 0) OR (kind = 'ADJUST' AND points <> 0));
ALTER TABLE sales ADD CONSTRAINT sales_discounts_non_negative
  CHECK (discount_kobo >= 0 AND points_kobo >= 0 AND points_redeemed >= 0 AND points_earned >= 0);
ALTER TABLE sale_lines ADD CONSTRAINT sale_lines_discount_non_negative CHECK (discount_kobo >= 0);
ALTER TABLE prescriptions ADD CONSTRAINT prescriptions_override_has_reason
  CHECK (kind <> 'OVERRIDE' OR length(btrim(coalesce(override_reason, ''))) >= 10);
ALTER TABLE prescriptions ADD CONSTRAINT prescriptions_has_products CHECK (cardinality(product_ids) > 0);
ALTER TABLE discount_codes ADD CONSTRAINT discount_codes_code_format CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$');
ALTER TABLE discount_codes ADD CONSTRAINT discount_codes_kind_value CHECK (
  (kind = 'PERCENT' AND percent_bps BETWEEN 1 AND 10000 AND amount_kobo IS NULL)
  OR (kind = 'FIXED' AND amount_kobo > 0 AND percent_bps IS NULL AND max_discount_kobo IS NULL));
ALTER TABLE discount_codes ADD CONSTRAINT discount_codes_dates CHECK (starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on);
ALTER TABLE discount_codes ADD CONSTRAINT discount_codes_limits CHECK (
  (max_uses IS NULL OR max_uses > 0) AND (max_uses_per_customer IS NULL OR max_uses_per_customer > 0)
  AND min_spend_kobo >= 0 AND (max_discount_kobo IS NULL OR max_discount_kobo > 0));
ALTER TABLE discount_redemptions ADD CONSTRAINT discount_redemptions_positive CHECK (discount_kobo > 0);

-- The app role: the points ledger and code uses are records and are never changed.
GRANT SELECT, INSERT, UPDATE ON customers, loyalty_settings, discount_codes, prescriptions TO pharmaplex_app;
REVOKE DELETE ON customers, loyalty_settings, discount_codes, prescriptions FROM pharmaplex_app;
GRANT SELECT, INSERT ON loyalty_entries, discount_redemptions, prescription_files TO pharmaplex_app;
REVOKE UPDATE, DELETE ON loyalty_entries, discount_redemptions, prescription_files FROM pharmaplex_app;
-- A prescription's file and its customer, products and approver never change once stored.
CREATE FUNCTION prescription_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.customer_id <> OLD.customer_id OR NEW.kind <> OLD.kind OR NEW.product_ids <> OLD.product_ids
     OR NEW.approved_by_id <> OLD.approved_by_id OR NEW.valid_until <> OLD.valid_until
     OR (OLD.file_mime IS NOT NULL AND NEW.file_mime IS DISTINCT FROM OLD.file_mime) THEN
    RAISE EXCEPTION 'A stored prescription cannot be changed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER prescriptions_fixed BEFORE UPDATE ON prescriptions
  FOR EACH ROW EXECUTE FUNCTION prescription_fixed();

-- Tenant isolation
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescription_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE discount_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE discount_redemptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON customers
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON loyalty_settings
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON loyalty_entries
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON prescriptions
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON prescription_files
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON discount_codes
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON discount_redemptions
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
