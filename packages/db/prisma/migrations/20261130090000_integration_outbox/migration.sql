-- The integration schema's outbox, inbox and idempotency keys, exactly as the
-- approved enterprise database architecture defines them.
--
-- integration.outbox: events are written in the same transaction as the change
--   they describe; the worker's outbox relay (P0 step 6) publishes them.
--   Partitioned by day. Daily partitions are created ahead and dropped 14 days
--   after every row is published by the worker's maintenance job; until then,
--   and as a safety net, rows land in the default partition.
-- integration.inbox: one row per (consumer, event) already handled, so a
--   repeated delivery is skipped.
-- integration.idempotency_keys: the first response to a request with an
--   Idempotency-Key header, returned again on a retry.

CREATE SCHEMA IF NOT EXISTS integration;

-- The relay reads every tenant's unpublished events, so it has its own role.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pharmaplex_relay') THEN
    CREATE ROLE pharmaplex_relay NOLOGIN;
  END IF;
END
$$;

DO $$
BEGIN
  EXECUTE format('GRANT pharmaplex_relay TO %I', current_user);
END
$$;

CREATE TABLE integration.outbox (
  id                uuid        NOT NULL,
  tenant_id         uuid        NOT NULL,
  aggregate_type    text        NOT NULL,
  aggregate_id      uuid        NOT NULL,
  aggregate_version integer     NOT NULL,
  event_type        text        NOT NULL,
  payload           jsonb       NOT NULL,
  occurred_at       timestamptz NOT NULL DEFAULT now(),
  published_at      timestamptz,
  attempts          smallint    NOT NULL DEFAULT 0,
  PRIMARY KEY (id, occurred_at),
  CONSTRAINT outbox_event_type_format CHECK (event_type ~ '^[a-z][a-z0-9]*\.[A-Z][A-Za-z0-9]+$'),
  CONSTRAINT outbox_attempts_non_negative CHECK (attempts >= 0)
) PARTITION BY RANGE (occurred_at);

CREATE TABLE integration.outbox_default PARTITION OF integration.outbox DEFAULT;

CREATE INDEX outbox_unpublished_idx ON integration.outbox (occurred_at) WHERE published_at IS NULL;
CREATE INDEX outbox_aggregate_idx ON integration.outbox (tenant_id, aggregate_type, aggregate_id, aggregate_version);

CREATE TABLE integration.inbox (
  consumer     text        NOT NULL,
  event_id     uuid        NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer, event_id)
);

CREATE TABLE integration.idempotency_keys (
  tenant_id    uuid        NOT NULL REFERENCES public.tenants (id),
  key          text        NOT NULL,
  route        text        NOT NULL,
  request_hash text        NOT NULL,
  response     jsonb,
  status_code  smallint,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, key),
  CONSTRAINT idempotency_key_format CHECK (length(key) BETWEEN 8 AND 200)
);

CREATE INDEX idempotency_keys_expiry_idx ON integration.idempotency_keys (expires_at);

-- Access. The app writes events and keys for its own tenant only; the relay
-- reads and marks events for every tenant; nobody else sees the schema.
GRANT USAGE ON SCHEMA integration TO pharmaplex_app, pharmaplex_relay;
GRANT SELECT, INSERT ON integration.outbox TO pharmaplex_app;
GRANT SELECT, UPDATE ON integration.outbox TO pharmaplex_relay;
GRANT SELECT, INSERT, UPDATE, DELETE ON integration.inbox TO pharmaplex_app, pharmaplex_relay;
GRANT SELECT, INSERT, UPDATE, DELETE ON integration.idempotency_keys TO pharmaplex_app;

ALTER TABLE integration.outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.idempotency_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON integration.outbox TO pharmaplex_app
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY relay_all_tenants ON integration.outbox TO pharmaplex_relay
  USING (true) WITH CHECK (true);
CREATE POLICY tenant_isolation ON integration.idempotency_keys TO pharmaplex_app
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
