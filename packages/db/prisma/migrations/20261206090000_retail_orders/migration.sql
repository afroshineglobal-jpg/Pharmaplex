-- P6 Retail commerce (ACR-07, ADR 0015): online orders from the shop, the
-- pharmacist's prescription reviews, and where each branch is on the map.

-- Branch coordinates, for the straight-line nearest-branch rule.
ALTER TABLE locations
  ADD COLUMN geo_lat numeric(9,6) CHECK (geo_lat BETWEEN -90 AND 90),
  ADD COLUMN geo_lng numeric(9,6) CHECK (geo_lng BETWEEN -180 AND 180),
  ADD CONSTRAINT locations_geo_pair CHECK ((geo_lat IS NULL) = (geo_lng IS NULL));
GRANT UPDATE (geo_lat, geo_lng) ON locations TO pharmaplex_app;

-- Stock that leaves with an online order.
ALTER TYPE "MovementKind" ADD VALUE IF NOT EXISTS 'ONLINE_SALE';

CREATE SCHEMA IF NOT EXISTS ordering;
CREATE SCHEMA IF NOT EXISTS rx;
GRANT USAGE ON SCHEMA ordering, rx TO pharmaplex_app;

CREATE TYPE ordering.order_status AS ENUM
  ('PENDING_PAYMENT', 'PENDING_RX', 'CONFIRMED', 'PICKING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED', 'REJECTED');

-- W-2026-000123: one series per tenant and year.
CREATE TABLE ordering.order_number_series (
  tenant_id uuid    NOT NULL REFERENCES public.tenants(id),
  year      integer NOT NULL,
  next_no   integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, year)
);

CREATE TABLE ordering.orders (
  id                  uuid    PRIMARY KEY,
  tenant_id           uuid    NOT NULL REFERENCES public.tenants(id),
  number              text    NOT NULL,
  channel             text    NOT NULL DEFAULT 'RETAIL' CHECK (channel IN ('RETAIL', 'WHOLESALE')),
  customer_id         uuid    NOT NULL REFERENCES public.customers(id),
  status              ordering.order_status NOT NULL,
  fulfilment          text    NOT NULL CHECK (fulfilment IN ('DELIVERY', 'PICKUP')),
  location_id         uuid    NOT NULL REFERENCES public.locations(id),
  address_id          uuid,
  -- the address as it was when ordered
  address             jsonb,
  subtotal_kobo       bigint  NOT NULL CHECK (subtotal_kobo >= 0),
  tax_kobo            bigint  NOT NULL CHECK (tax_kobo >= 0),
  delivery_fee_kobo   bigint  NOT NULL DEFAULT 0 CHECK (delivery_fee_kobo >= 0),
  total_kobo          bigint  NOT NULL CHECK (total_kobo >= 0),
  currency            char(3) NOT NULL,
  -- the company's prescription mode when the order was placed
  rx_mode             text    NOT NULL,
  rx_state            text    NOT NULL CHECK (rx_state IN ('NONE', 'PENDING', 'APPROVED', 'REVIEW_AFTER', 'REJECTED')),
  payment_account_id  uuid    REFERENCES payment.provider_accounts(id),
  payment_intent_id   uuid    REFERENCES payment.payment_intents(id),
  payment_status      text    NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PAID', 'REFUND_DUE', 'REFUNDED')),
  reservation_id      uuid    REFERENCES inventory.stock_reservations(id),
  customer_note       text,
  staff_note          text,
  cancel_reason       text,
  placed_at           timestamptz(3) NOT NULL DEFAULT now(),
  paid_at             timestamptz(3),
  completed_at        timestamptz(3),
  version             integer NOT NULL DEFAULT 1,
  updated_at          timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number),
  CHECK (fulfilment <> 'DELIVERY' OR address IS NOT NULL)
);
CREATE INDEX orders_status_idx ON ordering.orders (tenant_id, status, placed_at DESC);
CREATE INDEX orders_customer_idx ON ordering.orders (tenant_id, customer_id, placed_at DESC);

CREATE TABLE ordering.order_lines (
  id               uuid    PRIMARY KEY,
  tenant_id        uuid    NOT NULL REFERENCES public.tenants(id),
  order_id         uuid    NOT NULL REFERENCES ordering.orders(id),
  product_id       uuid    NOT NULL REFERENCES public.products(id),
  product_name     text    NOT NULL,
  packs            integer NOT NULL CHECK (packs > 0),
  -- base units (packs × pack size), as stock counts them
  quantity         integer NOT NULL CHECK (quantity > 0),
  unit_price_kobo  bigint  NOT NULL CHECK (unit_price_kobo >= 0),
  amount_kobo      bigint  NOT NULL CHECK (amount_kobo >= 0),
  tax_kobo         bigint  NOT NULL CHECK (tax_kobo >= 0),
  price_source     text    NOT NULL,
  drug_class       text    NOT NULL,
  -- NONE, APPROVED_BEFORE_DISPATCH, REVIEW_AFTER, REASON_REQUIRED (rxRequirement)
  rx_requirement   text    NOT NULL,
  bypass_reason    text,
  UNIQUE (order_id, product_id)
);

CREATE TABLE ordering.order_status_history (
  id         uuid    PRIMARY KEY,
  tenant_id  uuid    NOT NULL REFERENCES public.tenants(id),
  order_id   uuid    NOT NULL REFERENCES ordering.orders(id),
  status     ordering.order_status NOT NULL,
  note       text,
  -- a staff user, or null for the customer and the system
  by_user_id uuid,
  at         timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX order_status_history_order_idx ON ordering.order_status_history (order_id, at);

-- Prescriptions the shopper uploads, and the pharmacist's review of each line.
CREATE TABLE rx.prescription_uploads (
  id          uuid    PRIMARY KEY,
  tenant_id   uuid    NOT NULL REFERENCES public.tenants(id),
  customer_id uuid    NOT NULL REFERENCES public.customers(id),
  mime        text    NOT NULL,
  size_bytes  integer NOT NULL,
  data        bytea   NOT NULL,
  created_at  timestamptz(3) NOT NULL DEFAULT now()
);

CREATE TABLE rx.prescription_reviews (
  id             uuid    PRIMARY KEY,
  tenant_id      uuid    NOT NULL REFERENCES public.tenants(id),
  order_id       uuid    NOT NULL REFERENCES ordering.orders(id),
  order_line_id  uuid    NOT NULL REFERENCES ordering.order_lines(id),
  upload_id      uuid    REFERENCES rx.prescription_uploads(id),
  -- BEFORE_DISPATCH holds the order; AFTER_DISPATCH is checked once it has gone
  timing         text    NOT NULL CHECK (timing IN ('BEFORE_DISPATCH', 'AFTER_DISPATCH')),
  status         text    NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  decided_by_id  uuid    REFERENCES public.users(id),
  decided_at     timestamptz(3),
  note           text,
  created_at     timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE (order_line_id)
);
CREATE INDEX prescription_reviews_pending_idx ON rx.prescription_reviews (tenant_id, created_at) WHERE status = 'PENDING';

GRANT SELECT, INSERT, UPDATE ON ordering.order_number_series, ordering.orders, rx.prescription_reviews TO pharmaplex_app;
GRANT SELECT, INSERT ON ordering.order_lines, ordering.order_status_history, rx.prescription_uploads TO pharmaplex_app;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ordering.order_number_series', 'ordering.orders', 'ordering.order_lines',
                           'ordering.order_status_history', 'rx.prescription_uploads', 'rx.prescription_reviews'] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %s USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant())', t);
  END LOOP;
END $$;
