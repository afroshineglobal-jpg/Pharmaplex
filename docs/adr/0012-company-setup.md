# 0012. Company setup in Settings: locations, tax and receipts, categories, payment methods

- Status: Accepted
- Date: 2026-12-03
- Frozen documents affected: database architecture (new columns on `tenants`
  and `locations`, new table `product_categories`, two more `PaymentMethod`
  values). Approved by the client on 2026-12-03.

## Context

Outlets and warehouses, the tax rate, receipt text, product categories and
the till's tenders were fixed by the demo data or in code. The client wants the
owner to set them up in Settings.

## Decision

- **Outlets and warehouses** (`locations`): add, edit and close. New fields:
  phone, opening hours, the warehouse that restocks an outlet, and `active`.
  A closed location keeps its history but leaves every picker; it can close only
  with no stock, no open shift and no staff. In the app an outlet is the
  `BRANCH` kind.
- **Tax and receipts** (`tenants`): tax name and rate (basis points), tax
  number, contact details, receipt header and footer. The till and the server
  price sales with the company's rate (`priceLine`/`priceBasket` take `taxBps`),
  so both still agree. Sales keep the tax they were sold with.
- **Product categories** (`product_categories`): a managed list. Products keep
  the category name; renaming changes it on every product, and renaming to an
  existing name merges the two. A category in use cannot be deleted.
- **Payment methods** (`tenants.payment_methods`): each of cash, bank transfer,
  card, mobile money and insurance can be switched on and named. The server
  refuses a switched-off tender, except for sales made offline before the change.
- The session carries the tax, tenders and receipt details, so the till works
  offline with them.

## Consequences

Reports list every tender; ones with no sales are left out of the charts.
Changing a location's type is refused while it holds stock.
