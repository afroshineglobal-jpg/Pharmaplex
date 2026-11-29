-- What a product is and what it is used for, shown when staff hover over it.

-- AlterTable
ALTER TABLE "products" ADD COLUMN "description" TEXT,
ADD COLUMN "uses" TEXT;

-- Products with the same active ingredients are found by generic name.
CREATE INDEX products_tenant_generic_lower_idx ON products (tenant_id, lower(generic_name));
