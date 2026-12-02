-- New tenants keep their amounts in US dollars unless the owner picks another
-- currency in Settings (ADR 0009). Existing tenants keep their currency.
ALTER TABLE "public"."tenants" ALTER COLUMN "currency" SET DEFAULT 'USD';
