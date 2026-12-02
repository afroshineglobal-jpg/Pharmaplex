-- Product photos (ADR 0016): uploaded by staff, shown in the shop and the admin
-- app. Kept in the database until object storage (P0A A2, Cloudflare R2) is set
-- up; the API reads them through one place, so moving them is a later change.

CREATE TABLE product_images (
  id          uuid    PRIMARY KEY,
  tenant_id   uuid    NOT NULL REFERENCES tenants(id),
  product_id  uuid    NOT NULL REFERENCES products(id),
  mime        text    NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes  integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  data        bytea   NOT NULL,
  -- 0 is the main photo
  position    integer NOT NULL DEFAULT 0,
  created_by  uuid    REFERENCES users(id),
  created_at  timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX product_images_product_idx ON product_images (tenant_id, product_id, position);

GRANT SELECT, INSERT, UPDATE, DELETE ON product_images TO pharmaplex_app;
ALTER TABLE product_images ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON product_images
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
