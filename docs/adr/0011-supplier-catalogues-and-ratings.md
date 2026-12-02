# 0011. Supplier price catalogues and ratings, compared when ordering

- Status: Accepted
- Date: 2026-12-02
- Frozen documents affected: database architecture (new table
  `supplier_prices`; `suppliers.owner_rating`, `suppliers.rating_note`).
  Approved by the client on 2026-12-02.

## Context

Purchase orders were priced at each product's single "usual cost". The client
wants every supplier to have its own price catalogue, and the people ordering
to see the suppliers and their ratings side by side when creating a PO.

## Decision

- `supplier_prices` holds a supplier's price per pack for a product, with a
  minimum order in packs, an optional lead-time override and the supplier's
  own code. A new PO line is priced from the chosen supplier's catalogue, else
  the usual cost; the compare screen sends the exact prices it showed.
- A supplier's **rating** (0–5) is worked out, not typed in, from the last
  year: on-time deliveries (first goods received note by the expected date)
  35%, complete deliveries (packs received of packs ordered, on orders due)
  35%, price against the cheapest catalogue price for the same products 15%,
  and the owner's own 1–5 stars 15%. Unknown parts are left out and the rest
  re-weighted.
- API: `GET /api/v1/suppliers/scorecards`, `GET|PUT|DELETE
/api/v1/suppliers/:id/catalogue[/:productId]`, `PATCH
/api/v1/suppliers/:id/rating`, `GET /api/v1/purchasing/compare?productIds=`.
  Seeing needs `purchasing.view`; changing catalogues and stars needs
  `suppliers.manage`.

## Consequences

Ratings change as deliveries are received, with no job to run. Catalogue
prices are in the tenant's currency; suppliers that invoice in another
currency belong to the import flow (P9).
