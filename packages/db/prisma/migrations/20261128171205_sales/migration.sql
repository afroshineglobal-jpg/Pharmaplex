-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'TRANSFER', 'CARD');

-- CreateEnum
CREATE TYPE "SaleSource" AS ENUM ('POS', 'IMPORT');

-- CreateTable
CREATE TABLE "sales" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "location_id" UUID NOT NULL,
    "cashier_id" UUID NOT NULL,
    "source" "SaleSource" NOT NULL DEFAULT 'POS',
    "subtotal_kobo" BIGINT NOT NULL,
    "vat_kobo" BIGINT NOT NULL,
    "total_kobo" BIGINT NOT NULL,
    "cost_kobo" BIGINT NOT NULL,
    "change_kobo" BIGINT NOT NULL DEFAULT 0,
    "sold_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_lines" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "batch_id" UUID,
    "quantity" INTEGER NOT NULL,
    "amount_kobo" BIGINT NOT NULL,
    "vat_kobo" BIGINT NOT NULL,
    "cost_kobo" BIGINT NOT NULL,

    CONSTRAINT "sale_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_payments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount_kobo" BIGINT NOT NULL,
    "reference" TEXT,

    CONSTRAINT "sale_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sales_tenant_id_sold_at_idx" ON "sales"("tenant_id", "sold_at");

-- CreateIndex
CREATE INDEX "sales_tenant_id_location_id_sold_at_idx" ON "sales"("tenant_id", "location_id", "sold_at");

-- CreateIndex
CREATE UNIQUE INDEX "sales_tenant_id_number_key" ON "sales"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "sale_lines_tenant_id_product_id_idx" ON "sale_lines"("tenant_id", "product_id");

-- CreateIndex
CREATE INDEX "sale_lines_sale_id_idx" ON "sale_lines"("sale_id");

-- CreateIndex
CREATE INDEX "sale_payments_sale_id_idx" ON "sale_payments"("sale_id");

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_cashier_id_fkey" FOREIGN KEY ("cashier_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules the database enforces itself
ALTER TABLE sale_lines ADD CONSTRAINT sale_lines_quantity_positive CHECK (quantity > 0);
ALTER TABLE sale_lines ADD CONSTRAINT sale_lines_amounts_non_negative CHECK (amount_kobo >= 0 AND vat_kobo >= 0 AND cost_kobo >= 0);
ALTER TABLE sales ADD CONSTRAINT sales_amounts_add_up CHECK (total_kobo = subtotal_kobo + vat_kobo AND total_kobo >= 0 AND change_kobo >= 0);
ALTER TABLE sale_payments ADD CONSTRAINT sale_payments_amount_positive CHECK (amount_kobo > 0);
-- Till sales must say which batch was sold; only imported history may leave it out.
CREATE FUNCTION sale_line_batch_required() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.batch_id IS NULL AND (SELECT source FROM sales WHERE id = NEW.sale_id) = 'POS' THEN
    RAISE EXCEPTION 'A till sale line needs a batch';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sale_lines_batch_required BEFORE INSERT ON sale_lines
  FOR EACH ROW EXECUTE FUNCTION sale_line_batch_required();

-- The app role: a sale is a record and is never changed (voids and refunds come later as new rows)
REVOKE UPDATE, DELETE ON sales, sale_lines, sale_payments FROM pharmaplex_app;
GRANT SELECT, INSERT ON sales, sale_lines, sale_payments TO pharmaplex_app;

-- Tenant isolation
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sales
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON sale_lines
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON sale_payments
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
