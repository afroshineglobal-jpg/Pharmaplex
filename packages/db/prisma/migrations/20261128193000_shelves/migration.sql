-- CreateTable
CREATE TABLE "shelves" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "rack" TEXT NOT NULL,
    "label" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shelves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_placements" (
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "shelf_id" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_placements_pkey" PRIMARY KEY ("product_id","location_id")
);

-- CreateIndex
CREATE INDEX "shelves_tenant_id_location_id_idx" ON "shelves"("tenant_id", "location_id");

-- CreateIndex
CREATE UNIQUE INDEX "shelves_tenant_id_location_id_code_key" ON "shelves"("tenant_id", "location_id", "code");

-- CreateIndex
CREATE INDEX "product_placements_tenant_id_shelf_id_idx" ON "product_placements"("tenant_id", "shelf_id");

-- AddForeignKey
ALTER TABLE "shelves" ADD CONSTRAINT "shelves_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shelves" ADD CONSTRAINT "shelves_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_placements" ADD CONSTRAINT "product_placements_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_placements" ADD CONSTRAINT "product_placements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_placements" ADD CONSTRAINT "product_placements_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_placements" ADD CONSTRAINT "product_placements_shelf_id_fkey" FOREIGN KEY ("shelf_id") REFERENCES "shelves"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A product's home shelf must be in the same location as the placement.
CREATE UNIQUE INDEX shelves_id_location_key ON shelves (id, location_id);
ALTER TABLE product_placements ADD CONSTRAINT product_placements_shelf_same_location
  FOREIGN KEY (shelf_id, location_id) REFERENCES shelves (id, location_id);
ALTER TABLE shelves ADD CONSTRAINT shelves_code_not_blank CHECK (btrim(code) <> '' AND btrim(rack) <> '');

GRANT SELECT, INSERT, UPDATE, DELETE ON shelves, product_placements TO pharmaplex_app;

-- Tenant isolation
ALTER TABLE shelves ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_placements ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON shelves
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON product_placements
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
