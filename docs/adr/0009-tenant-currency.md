# 0009. Amounts are in the tenant's currency; USD is the default

- Status: Accepted
- Date: 2026-12-02
- Frozen documents affected: database architecture (one column default changed). Approved by the client on 2026-12-02.

## Context

The client asked for US dollars as the default currency. The database already
has `tenants.currency` (it defaulted to NGN), and every amount is held as an
integer of minor units in columns named `*_kobo`.

## Decision

- Every amount of a tenant is in the minor units of `tenants.currency`: cents
  for USD, kobo for NGN. The `*_kobo` column names stay, read as "minor units";
  renaming every money column would touch the whole frozen schema for no
  change in meaning.
- New tenants default to `USD`. The owner can change the currency in Settings.
  Changing it changes how amounts are shown, never their values: no conversion.
- Formatting goes through `formatMoney(minor, currency)` in `@pharmaplex/domain`
  and, in the admin app, `money()` / `sym()` in `apps/web/src/format.ts`, which
  read the signed-in tenant's currency. Server messages show plain amounts
  without a sign (`formatAmount`).
- The demo company is priced in US dollars, with English names for its people.

## Consequences

Nothing converts between currencies. A tenant that trades in several currencies
(imports) records foreign amounts with their own currency and rate, as the
import tables in the frozen design already do.
