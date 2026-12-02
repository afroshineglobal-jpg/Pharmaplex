-- Provider plug-ins (ADR 0014): SMS gateways (notify schema) and payment
-- gateways (payment schema) the owner connects in Settings → Integrations.
-- Secrets are stored encrypted by the API (AES-256-GCM); the database never
-- sees them in plain text. The frozen design's secret_ref (a secrets store
-- key) becomes secret_ciphertext until a secrets store exists.

CREATE SCHEMA IF NOT EXISTS notify;
CREATE SCHEMA IF NOT EXISTS payment;
GRANT USAGE ON SCHEMA notify, payment TO pharmaplex_app;

CREATE TYPE public."IntegrationMode" AS ENUM ('TEST', 'LIVE');

-- SMS (later email and WhatsApp) gateways
CREATE TABLE notify.provider_accounts (
  id                uuid    PRIMARY KEY,
  tenant_id         uuid    NOT NULL REFERENCES public.tenants(id),
  channel           text    NOT NULL DEFAULT 'SMS' CHECK (channel IN ('SMS', 'EMAIL', 'WHATSAPP')),
  -- TERMII, TWILIO, AFRICAS_TALKING, GENERIC_HTTP, LOG
  provider          text    NOT NULL,
  display_name      text    NOT NULL CHECK (btrim(display_name) <> ''),
  mode              public."IntegrationMode" NOT NULL DEFAULT 'TEST',
  settings          jsonb   NOT NULL DEFAULT '{}',
  secret_ciphertext text,
  priority          smallint NOT NULL DEFAULT 10,
  active            boolean NOT NULL DEFAULT true,
  created_at        timestamptz(3) NOT NULL DEFAULT now(),
  updated_at        timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX notify_provider_accounts_tenant_idx ON notify.provider_accounts (tenant_id, channel, priority);

-- Every message sent. One-time codes keep a masked body only.
CREATE TABLE notify.messages (
  id                  uuid    PRIMARY KEY,
  tenant_id           uuid    NOT NULL REFERENCES public.tenants(id),
  template_key        text    NOT NULL,
  channel             text    NOT NULL,
  to_address          text    NOT NULL,
  body_rendered       text    NOT NULL,
  status              text    NOT NULL CHECK (status IN ('QUEUED', 'SENT', 'DELIVERED', 'FAILED')),
  provider            text,
  provider_account_id uuid REFERENCES notify.provider_accounts(id),
  provider_ref        text,
  error               text,
  created_at          timestamptz(3) NOT NULL DEFAULT now(),
  sent_at             timestamptz(3)
);
CREATE INDEX notify_messages_tenant_idx ON notify.messages (tenant_id, created_at DESC);

-- Payment gateways (frozen design, plus settings and encrypted secrets)
CREATE TABLE payment.provider_accounts (
  id                        uuid    PRIMARY KEY,
  tenant_id                 uuid    NOT NULL REFERENCES public.tenants(id),
  -- PAYSTACK, FLUTTERWAVE, STRIPE, GENERIC_HTTP, MANUAL
  provider                  text    NOT NULL,
  display_name              text    NOT NULL CHECK (btrim(display_name) <> ''),
  methods                   text[]  NOT NULL DEFAULT '{card}',
  mode                      public."IntegrationMode" NOT NULL DEFAULT 'TEST',
  settings                  jsonb   NOT NULL DEFAULT '{}',
  secret_ciphertext         text,
  priority                  smallint NOT NULL DEFAULT 10,
  active                    boolean NOT NULL DEFAULT true,
  created_at                timestamptz(3) NOT NULL DEFAULT now(),
  updated_at                timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, provider, mode, display_name)
);

CREATE TYPE payment.payment_status AS ENUM
  ('CREATED', 'PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'EXPIRED', 'PARTLY_REFUNDED', 'REFUNDED');

CREATE TABLE payment.payment_intents (
  -- also the reference sent to the gateway, so a retry never charges twice
  id                  uuid    PRIMARY KEY,
  tenant_id           uuid    NOT NULL REFERENCES public.tenants(id),
  purpose             text    NOT NULL CHECK (purpose IN ('ORDER', 'ORDER_DEPOSIT', 'INVOICE', 'DELIVERY_COD', 'TEST')),
  -- order or invoice reference until those tables exist (P6, P7 add the keys)
  source_ref          text    NOT NULL,
  customer_email      text,
  customer_phone      text,
  amount_kobo         bigint  NOT NULL CHECK (amount_kobo > 0),
  currency            char(3) NOT NULL,
  provider_account_id uuid    NOT NULL REFERENCES payment.provider_accounts(id),
  status              payment.payment_status NOT NULL DEFAULT 'CREATED',
  provider_ref        text,
  checkout_url        text,
  return_url          text,
  succeeded_at        timestamptz(3),
  expires_at          timestamptz(3),
  refunded_kobo       bigint  NOT NULL DEFAULT 0 CHECK (refunded_kobo >= 0 AND refunded_kobo <= amount_kobo),
  version             integer NOT NULL DEFAULT 1,
  created_at          timestamptz(3) NOT NULL DEFAULT now(),
  updated_at          timestamptz(3) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX payment_intents_provider_ref ON payment.payment_intents (tenant_id, provider_account_id, provider_ref)
  WHERE provider_ref IS NOT NULL;
CREATE INDEX payment_intents_source_idx ON payment.payment_intents (tenant_id, purpose, source_ref);

-- Webhooks as received. A repeated event is stored once and ignored.
CREATE TABLE payment.webhook_receipts (
  id                  uuid    PRIMARY KEY,
  tenant_id           uuid    NOT NULL REFERENCES public.tenants(id),
  provider_account_id uuid    NOT NULL REFERENCES payment.provider_accounts(id),
  provider_event_id   text    NOT NULL,
  signature_valid     boolean NOT NULL,
  payload             jsonb   NOT NULL,
  payment_intent_id   uuid REFERENCES payment.payment_intents(id),
  outcome             text,
  received_at         timestamptz(3) NOT NULL DEFAULT now(),
  processed_at        timestamptz(3),
  UNIQUE (tenant_id, provider_account_id, provider_event_id)
);

GRANT SELECT, INSERT, UPDATE ON notify.provider_accounts, notify.messages,
  payment.provider_accounts, payment.payment_intents, payment.webhook_receipts TO pharmaplex_app;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['notify.provider_accounts', 'notify.messages', 'payment.provider_accounts',
                           'payment.payment_intents', 'payment.webhook_receipts'] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %s USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant())', t);
  END LOOP;
END $$;
