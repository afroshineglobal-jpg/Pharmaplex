-- P5 Commerce foundations (ACR-07, ADR 0013): three new roles, product
-- visibility and drug class, online prescription modes, customer first and
-- last names, the party schema's addresses, sign-in identities and one-time
-- codes, the inventory schema's stock reservations, and the pricing schema's
-- base price lists. Table names follow the approved database architecture.

-- 1. Roles ----------------------------------------------------------------
-- Accountant: credit, invoices and payments, all branches.
-- Commercial manager: wholesale accounts and approves every wholesale order.
-- Courier: own staff or a third-party courier company's rider; sees only their deliveries.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'ACCOUNTANT';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'COMMERCIAL_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'COURIER';

-- 2. Product visibility and drug class --------------------------------------
CREATE TYPE "SalesChannel" AS ENUM ('RETAIL', 'WHOLESALE', 'BOTH', 'INTERNAL_ONLY');
CREATE TYPE "DrugClass" AS ENUM ('OTC', 'POM', 'CONTROLLED', 'NARCOTIC', 'PSYCHOTROPIC');

ALTER TABLE "products"
  ADD COLUMN "sales_channel" "SalesChannel" NOT NULL DEFAULT 'BOTH',
  -- Nothing is listed online or to wholesale buyers until the owner says so.
  ADD COLUMN "visible_online" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "visible_wholesale" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "drug_class" "DrugClass" NOT NULL DEFAULT 'OTC';

UPDATE products SET drug_class = 'POM' WHERE prescription_only;

-- prescription_only (used by the till) follows drug_class: anything but OTC
-- needs a prescription. Older code that only sets prescription_only still works.
CREATE OR REPLACE FUNCTION products_sync_drug_class() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.drug_class = 'OTC' AND NEW.prescription_only THEN NEW.drug_class := 'POM'; END IF;
  ELSIF NEW.drug_class IS DISTINCT FROM OLD.drug_class THEN
    NULL; -- drug_class changed: it wins
  ELSIF NEW.prescription_only IS DISTINCT FROM OLD.prescription_only THEN
    NEW.drug_class := CASE WHEN NEW.prescription_only THEN 'POM'::"DrugClass" ELSE 'OTC'::"DrugClass" END;
  END IF;
  NEW.prescription_only := NEW.drug_class <> 'OTC';
  -- Internal-only products are never listed.
  IF NEW.sales_channel = 'INTERNAL_ONLY' THEN
    NEW.visible_online := false;
    NEW.visible_wholesale := false;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER products_sync_drug_class BEFORE INSERT OR UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION products_sync_drug_class();

GRANT UPDATE (sales_channel, visible_online, visible_wholesale, drug_class) ON products TO pharmaplex_app;

-- 3. Online prescription modes (online channels only; the till is unchanged) --
CREATE TYPE "RxMode" AS ENUM ('STRICT', 'SEMI_STRICT', 'BYPASS_ALLOWED');
ALTER TABLE "tenants"
  ADD COLUMN "online_rx_mode" "RxMode" NOT NULL DEFAULT 'STRICT',
  ADD COLUMN "wholesale_rx_mode" "RxMode" NOT NULL DEFAULT 'STRICT',
  -- How long an unpaid basket holds stock
  ADD COLUMN "reservation_hold_minutes" INTEGER NOT NULL DEFAULT 15;
ALTER TABLE tenants ADD CONSTRAINT tenants_hold_minutes_range CHECK (reservation_hold_minutes BETWEEN 1 AND 1440);
GRANT UPDATE (online_rx_mode, wholesale_rx_mode, reservation_hold_minutes) ON tenants TO pharmaplex_app;

-- 4. Customer first and last names ------------------------------------------
ALTER TABLE "customers"
  ADD COLUMN "first_name" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "last_name" TEXT NOT NULL DEFAULT '';
UPDATE customers SET
  first_name = split_part(btrim(full_name), ' ', 1),
  last_name = btrim(substr(btrim(full_name), length(split_part(btrim(full_name), ' ', 1)) + 1));

-- full_name stays for search and receipts. Whichever side changed wins.
CREATE OR REPLACE FUNCTION customers_sync_names() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND btrim(NEW.first_name) <> '')
     OR (TG_OP = 'UPDATE' AND (NEW.first_name IS DISTINCT FROM OLD.first_name OR NEW.last_name IS DISTINCT FROM OLD.last_name)) THEN
    NEW.first_name := btrim(NEW.first_name);
    NEW.last_name := btrim(NEW.last_name);
    NEW.full_name := btrim(NEW.first_name || ' ' || NEW.last_name);
  ELSIF TG_OP = 'INSERT' OR NEW.full_name IS DISTINCT FROM OLD.full_name THEN
    NEW.first_name := split_part(btrim(NEW.full_name), ' ', 1);
    NEW.last_name := btrim(substr(btrim(NEW.full_name), length(split_part(btrim(NEW.full_name), ' ', 1)) + 1));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER customers_sync_names BEFORE INSERT OR UPDATE ON customers
  FOR EACH ROW EXECUTE FUNCTION customers_sync_names();
GRANT UPDATE (first_name, last_name) ON customers TO pharmaplex_app;

-- 5. party: addresses, sign-in identities, one-time codes --------------------
CREATE SCHEMA IF NOT EXISTS party;
GRANT USAGE ON SCHEMA party TO pharmaplex_app;

CREATE TYPE party.address_owner AS ENUM ('CUSTOMER', 'BUSINESS_ACCOUNT', 'SUPPLIER');
CREATE TYPE party.address_purpose AS ENUM ('HOME', 'OFFICE', 'BRANCH', 'WAREHOUSE', 'TEMPORARY');
CREATE TYPE party.identity_kind AS ENUM ('PHONE_OTP', 'EMAIL_PASSWORD');
CREATE TYPE party.otp_purpose AS ENUM ('SIGN_UP', 'SIGN_IN', 'CHECKOUT', 'ORDER_PICKUP');

CREATE TABLE party.addresses (
  id            uuid        PRIMARY KEY,
  tenant_id     uuid        NOT NULL REFERENCES public.tenants(id),
  owner_type    party.address_owner   NOT NULL,
  owner_id      uuid        NOT NULL,
  purpose       party.address_purpose NOT NULL,
  label         text,
  line1         text        NOT NULL CHECK (btrim(line1) <> ''),
  line2         text,
  area          text,
  lga           text,
  state         text        NOT NULL CHECK (btrim(state) <> ''),
  landmark      text,
  geo_lat       numeric(9,6) CHECK (geo_lat BETWEEN -90 AND 90),
  geo_lng       numeric(9,6) CHECK (geo_lng BETWEEN -180 AND 180),
  contact_name  text,
  contact_phone text,
  is_default    boolean     NOT NULL DEFAULT false,
  valid_until   date,
  active        boolean     NOT NULL DEFAULT true,
  created_at    timestamptz(3) NOT NULL DEFAULT now(),
  updated_at    timestamptz(3) NOT NULL DEFAULT now(),
  CHECK ((geo_lat IS NULL) = (geo_lng IS NULL)),
  CHECK (purpose <> 'TEMPORARY' OR valid_until IS NOT NULL)
);
CREATE INDEX addresses_owner_idx ON party.addresses (tenant_id, owner_type, owner_id);
-- One default address per owner and purpose.
CREATE UNIQUE INDEX addresses_one_default ON party.addresses (tenant_id, owner_type, owner_id, purpose)
  WHERE is_default AND active;

CREATE TABLE party.channel_identities (
  id              uuid        PRIMARY KEY,
  tenant_id       uuid        NOT NULL REFERENCES public.tenants(id),
  customer_id     uuid        NOT NULL REFERENCES public.customers(id),
  kind            party.identity_kind NOT NULL,
  -- E.164 phone for PHONE_OTP, lower-case email for EMAIL_PASSWORD
  login           text        NOT NULL,
  password_hash   text,
  verified_at     timestamptz(3),
  failed_attempts integer     NOT NULL DEFAULT 0,
  locked_until    timestamptz(3),
  last_sign_in_at timestamptz(3),
  created_at      timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, kind, login),
  CHECK (kind <> 'EMAIL_PASSWORD' OR password_hash IS NOT NULL)
);

CREATE TABLE party.otp_challenges (
  id            uuid        PRIMARY KEY,
  tenant_id     uuid        NOT NULL REFERENCES public.tenants(id),
  phone         text        NOT NULL,
  purpose       party.otp_purpose NOT NULL,
  -- HMAC of the code; the code itself is never stored
  code_hash     text        NOT NULL,
  expires_at    timestamptz(3) NOT NULL,
  attempts_left smallint    NOT NULL DEFAULT 5 CHECK (attempts_left >= 0),
  consumed_at   timestamptz(3),
  requested_ip  inet,
  created_at    timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX otp_challenges_phone_idx ON party.otp_challenges (tenant_id, phone, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON party.addresses, party.channel_identities, party.otp_challenges TO pharmaplex_app;

-- 6. inventory: stock reservations ------------------------------------------
CREATE SCHEMA IF NOT EXISTS inventory;
GRANT USAGE ON SCHEMA inventory TO pharmaplex_app;

CREATE TYPE inventory.reservation_state AS ENUM ('HELD', 'FIRM', 'CONSUMED', 'RELEASED', 'EXPIRED');
CREATE TYPE inventory.release_reason AS ENUM ('CANCELLED', 'GATE_FAILED', 'PAYMENT_TIMEOUT', 'RECALL', 'REALLOCATED', 'EXPIRED');

-- HELD: a basket or unpaid order, until expires_at. FIRM: paid or approved,
-- no expiry. CONSUMED: the stock left (sale or dispatch). RELEASED, EXPIRED: gone.
CREATE TABLE inventory.stock_reservations (
  id              uuid        PRIMARY KEY,
  tenant_id       uuid        NOT NULL REFERENCES public.tenants(id),
  location_id     uuid        NOT NULL REFERENCES public.locations(id),
  -- What holds the stock: ORDER, CART or MANUAL, and its id or reference
  source_type     text        NOT NULL CHECK (source_type IN ('ORDER', 'CART', 'MANUAL')),
  source_ref      text        NOT NULL,
  state           inventory.reservation_state NOT NULL DEFAULT 'HELD',
  expires_at      timestamptz(3),
  released_reason inventory.release_reason,
  note            text,
  created_by      uuid,
  created_at      timestamptz(3) NOT NULL DEFAULT now(),
  firmed_at       timestamptz(3),
  closed_at       timestamptz(3),
  CHECK (state <> 'HELD' OR expires_at IS NOT NULL),
  CHECK (state <> 'RELEASED' OR released_reason IS NOT NULL),
  CHECK (state IN ('RELEASED', 'EXPIRED') OR released_reason IS NULL)
);
CREATE INDEX stock_reservations_open_idx ON inventory.stock_reservations (tenant_id, location_id)
  WHERE state IN ('HELD', 'FIRM');
CREATE INDEX stock_reservations_source_idx ON inventory.stock_reservations (tenant_id, source_type, source_ref);

CREATE TABLE inventory.reservation_lines (
  id             uuid    PRIMARY KEY,
  tenant_id      uuid    NOT NULL REFERENCES public.tenants(id),
  reservation_id uuid    NOT NULL REFERENCES inventory.stock_reservations(id),
  product_id     uuid    NOT NULL REFERENCES public.products(id),
  -- Base units (tablets, bottles), as stock_levels counts them
  quantity       integer NOT NULL CHECK (quantity > 0),
  UNIQUE (reservation_id, product_id)
);
CREATE INDEX reservation_lines_product_idx ON inventory.reservation_lines (tenant_id, product_id);

GRANT SELECT, INSERT, UPDATE ON inventory.stock_reservations TO pharmaplex_app;
GRANT SELECT, INSERT ON inventory.reservation_lines TO pharmaplex_app;

-- 7. pricing: base price lists per channel -----------------------------------
CREATE SCHEMA IF NOT EXISTS pricing;
GRANT USAGE ON SCHEMA pricing TO pharmaplex_app;

-- One base list per channel (RETAIL online, WHOLESALE). A product with no
-- entry sells at its pack price. Price groups and contract terms come in P7.
CREATE TABLE pricing.price_lists (
  id         uuid    PRIMARY KEY,
  tenant_id  uuid    NOT NULL REFERENCES public.tenants(id),
  channel    text    NOT NULL CHECK (channel IN ('RETAIL', 'WHOLESALE')),
  name       text    NOT NULL CHECK (btrim(name) <> ''),
  is_base    boolean NOT NULL DEFAULT true,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX price_lists_one_base ON pricing.price_lists (tenant_id, channel) WHERE is_base;

CREATE TABLE pricing.price_entries (
  id              uuid    PRIMARY KEY,
  tenant_id       uuid    NOT NULL REFERENCES public.tenants(id),
  price_list_id   uuid    NOT NULL REFERENCES pricing.price_lists(id),
  product_id      uuid    NOT NULL REFERENCES public.products(id),
  -- One pack, in minor units of the tenant's currency
  pack_price_kobo bigint  NOT NULL CHECK (pack_price_kobo > 0),
  -- Smallest number of packs per order line (wholesale)
  min_packs       integer NOT NULL DEFAULT 1 CHECK (min_packs >= 1),
  updated_at      timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE (price_list_id, product_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON pricing.price_lists, pricing.price_entries TO pharmaplex_app;

-- Row-level security on every new table -------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['party.addresses', 'party.channel_identities', 'party.otp_challenges',
                           'inventory.stock_reservations', 'inventory.reservation_lines',
                           'pricing.price_lists', 'pricing.price_entries'] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %s USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant())', t);
  END LOOP;
END $$;
