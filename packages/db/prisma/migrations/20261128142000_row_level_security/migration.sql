-- Row-level security: tenant isolation enforced by PostgreSQL itself.
--
-- The API runs every tenant request inside a transaction that does
--   SET LOCAL ROLE pharmaplex_app;
--   SELECT set_config('app.tenant_id', '<tenant uuid>', true);
-- pharmaplex_app is not the table owner and not a superuser, so these
-- policies always apply to it. If app.tenant_id is not set, no rows match.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pharmaplex_app') THEN
    CREATE ROLE pharmaplex_app NOLOGIN;
  END IF;
END
$$;

-- Let the migration user switch into the app role.
DO $$
BEGIN
  EXECUTE format('GRANT pharmaplex_app TO %I', current_user);
END
$$;

GRANT USAGE ON SCHEMA public TO pharmaplex_app;
GRANT SELECT ON tenants TO pharmaplex_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON locations, users, products TO pharmaplex_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO pharmaplex_app;

CREATE FUNCTION app_current_tenant() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

ALTER TABLE locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON locations
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON users
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON products
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
