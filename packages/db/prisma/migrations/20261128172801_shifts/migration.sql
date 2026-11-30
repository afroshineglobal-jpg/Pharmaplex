-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "shift_id" UUID;

-- CreateTable
CREATE TABLE "shifts" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "cashier_id" UUID NOT NULL,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opening_float_kobo" BIGINT NOT NULL,
    "closed_at" TIMESTAMPTZ(3),
    "expected_cash_kobo" BIGINT,
    "counted_cash_kobo" BIGINT,
    "note" TEXT,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shifts_tenant_id_location_id_opened_at_idx" ON "shifts"("tenant_id", "location_id", "opened_at");

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_cashier_id_fkey" FOREIGN KEY ("cashier_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One open shift per cashier at a time
CREATE UNIQUE INDEX shifts_one_open_per_cashier ON shifts (tenant_id, cashier_id) WHERE closed_at IS NULL;
ALTER TABLE shifts ADD CONSTRAINT shifts_amounts_non_negative
  CHECK (opening_float_kobo >= 0 AND (counted_cash_kobo IS NULL OR counted_cash_kobo >= 0));
ALTER TABLE shifts ADD CONSTRAINT shifts_closed_consistently
  CHECK ((closed_at IS NULL) = (counted_cash_kobo IS NULL));

-- The app role may close a shift (an update) but never delete one
REVOKE DELETE ON shifts FROM pharmaplex_app;
GRANT SELECT, INSERT, UPDATE ON shifts TO pharmaplex_app;

ALTER TABLE shifts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON shifts
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
