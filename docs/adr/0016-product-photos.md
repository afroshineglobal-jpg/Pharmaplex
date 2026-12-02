# 0016. Product photos, and drawn packs when there is none

- Status: Accepted
- Date: 2026-12-07
- Frozen documents affected: database architecture (new `product_images`).
  Requested by the client on 2026-12-06.

## Decision

- **Photos.** Staff who manage stock (`stock.manage`) add up to 8 photos per
  product on the product page (JPEG, PNG or WebP, up to 5 MB, checked by their
  first bytes), choose the main one and remove them. The main photo shows in
  the online shop, the product page gallery and the Online catalogue list.
- **Storage.** In `product_images` (bytea) until object storage (P0A A2,
  Cloudflare R2) is set up; one service reads and writes them, so moving them
  later changes nothing else.
- **Serving.** `GET /api/v1/shop/:tenant/images/:id`, public (product photos are
  not private) and cached for a year: an id always names the same bytes.
- **Drawn packs.** A product with no photo gets a drawn pack in the shop: the
  shape follows the dosage form (carton, bottle, tube, dropper, vial, inhaler,
  sachet, kit), the colours the category, and it carries the name and
  strength. The demo uses these: brand photos belong to their manufacturers
  and are not copied in.
