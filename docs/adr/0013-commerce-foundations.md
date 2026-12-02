# 0013. Commerce foundations (P5): roles, online catalogue, reservations, parties, base prices, Rx modes

- Status: Accepted
- Date: 2026-12-04
- Frozen documents affected: commerce, database and implementation
  architecture, as amended by ACR-07 (approved by the client on 2026-12-03).

## Context

ACR-07 splits selling into a retail channel (online shop) and a wholesale
channel, and moves the commerce phases (P5–P8) ahead of controlled drugs and
imports. P5 lays the foundations both channels share. The frozen database
design already names most tables; this ADR records what P5 builds and where
it differs.

## Decision

- **Roles.** Three built-in roles join the `Role` enum: `ACCOUNTANT` (credit,
  invoices, payments), `COMMERCIAL_MANAGER` (wholesale accounts; approves every
  wholesale order) and `COURIER` (own staff or third-party; own deliveries only).
  None is tied to a branch. Functions for P6–P8 are defined now
  (`commerce.catalogue.manage`, `reservations.*`, `rx.review`,
  `online.orders.manage`, `wholesale.accounts.manage`,
  `wholesale.orders.approve`, `credit.manage`, `payments.reconcile`,
  `deliveries.manage`, `deliveries.run`) so owners can set roles up ahead; the
  screens arrive with their phase. Permission map version 3.
- **Product visibility** (`products`): `sales_channel` (RETAIL, WHOLESALE, BOTH,
  INTERNAL_ONLY), `visible_online`, `visible_wholesale` and `drug_class` (OTC,
  POM, CONTROLLED, NARCOTIC, PSYCHOTROPIC). Listed on a channel = active,
  allowed by the sales channel, and switched on. New products are not listed
  until the owner says so. A trigger keeps `prescription_only` (used by the
  till) in step with `drug_class` and unlists internal-only products.
- **Online prescription modes** (`tenants.online_rx_mode`, `wholesale_rx_mode`):
  STRICT (approved before dispatch), SEMI_STRICT (ships; reviewed after),
  BYPASS_ALLOWED (ships with a written reason; reviewed after). Controlled,
  narcotic and psychotropic lines always need a pharmacist's approval before
  dispatch. Online channels only; the till is unchanged. The rule is
  `rxGate()` in `@pharmaplex/domain`; P6 applies it to orders.
- **Reservations** (`inventory.stock_reservations`, `inventory.reservation_lines`):
  HELD (expires after `tenants.reservation_hold_minutes`, default 15), FIRM,
  CONSUMED, RELEASED (with a reason), EXPIRED. Available to sell = on hand in
  unexpired batches − HELD (not expired) − FIRM. Holding takes a per-product
  advisory lock, so two baskets cannot take the same last packs. Expired holds
  stop counting at once and are marked EXPIRED on the next hold or list.
  Consuming happens in the transaction that moves the stock (P6/P7).
- **Parties** (`party` schema): `addresses` as frozen (one default per owner
  and purpose; temporary addresses need an end date; coordinates for the
  straight-line nearest-location rule), `channel_identities` and
  `otp_challenges`. Codes are 6 digits, kept only as an HMAC, valid 5 minutes,
  5 tries, at most 3 per phone in 10 minutes. No SMS provider yet: outside
  production the API returns the code so the flow can be tried. Shop sessions
  come with the retail portal (P6).
- **Customer names**: `customers.first_name` and `last_name`; `full_name` stays
  for search and receipts and a trigger keeps the three in step, so older code
  that writes `full_name` still works.
- **Base prices** (`pricing` schema): one base `price_list` per channel and
  `price_entries` (pack price, minimum packs). A product with no entry sells at
  its pack price. Price groups and contract terms come with distribution (P7).

## Differences from the frozen design

- `inventory.stock_reservations` uses `source_type`/`source_ref` instead of an
  order foreign key, because orders (P6) do not exist yet; P6 adds the key.
- `pricing.price_lists` has `channel` and `is_base` only; `price_groups`,
  `category_prices` and `contract_terms` are deferred to P7.
- Existing tables stay in `public`; new P5 tables go in their frozen schemas.

## Consequences

- Staging gets the new roles, controlled lines and a wholesale price list on its
  next start (demo seed), and on Reset demo.
- API: `/api/v1/commerce/catalogue`, `/commerce/prices/:channel`,
  `/commerce/settings`, `/reservations`, `/reservations/availability`,
  `/customers/:id/addresses`, `/otp/request`, `/otp/verify` (public).
- Admin app: Online catalogue page, Settings → Online selling, three roles in
  Settings → Roles, a start page for roles with no dashboard.
