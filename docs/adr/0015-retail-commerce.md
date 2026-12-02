# 0015. Retail commerce (P6): the online shop, online orders, prescription reviews

- Status: Accepted
- Date: 2026-12-06
- Frozen documents affected: commerce and database architecture, as amended by
  ACR-07 (`ordering` and `rx` schemas; `locations.geo_lat/geo_lng`;
  `MovementKind.ONLINE_SALE`).

## Decision

- **Shopper sign-in.** Phone and a one-time code (P5, sent by the SMS gateways
  of ADR 0014). A phone seen for the first time gives a first name and is
  signed up. The shop token has `aud: "shop"`, lasts 30 days, and never opens
  staff routes (the staff guard refuses any token with an audience).
- **Shop API** (`/api/v1/shop/:tenant/...`): shop info (branches, categories,
  ways to pay, prescription mode), catalogue (products listed for RETAIL, retail
  base prices, in stock at some branch), sign-in, profile, addresses,
  prescription uploads (image or PDF, checked by its first bytes, up to 10 MB),
  quote, orders, payment check on return, cancel.
- **One branch per order.** Collection: the chosen branch must have everything.
  Delivery: branches by straight-line distance from the address (branches
  without coordinates last); the first that has everything fills it. Otherwise
  the order is refused (NO_SINGLE_BRANCH): retail orders are not split.
- **Prices and tax.** Retail base list, else the pack price; the company's tax
  rate on taxable products. Online sells whole packs. Delivery is free until
  delivery zones and rates come with P8.
- **Prescriptions.** Each line gets the requirement of its drug class and the
  company's online mode (`rxRequirement`); `rxGate` refuses an order that lacks
  a prescription (RX_REQUIRED). Lines that must be approved before dispatch get a
  BEFORE_DISPATCH review and the order waits in PENDING_RX; semi-strict and
  bypass lines get an AFTER_DISPATCH review and the order goes on. Controlled
  lines always wait. A pharmacist (`rx.review`, own branch) approves or rejects;
  rejecting before dispatch stops the order and releases its stock; after
  dispatch it flags the order for follow-up.
- **Order life.** PENDING_PAYMENT → (paid) PENDING_RX or CONFIRMED → PICKING →
  READY → OUT_FOR_DELIVERY → COMPLETED (collection: READY → COMPLETED);
  CANCELLED and REJECTED. Stock is HELD when the order is placed, FIRM once paid
  (or at once for pay on delivery), and leaves the ledger (FEFO, `ONLINE_SALE`)
  when the order leaves the branch, closing the reservation. Unpaid orders are
  cancelled once their hold runs out; money that arrives for a cancelled order
  is marked for refund. Pay on delivery is marked paid when the order is
  completed.
- **Payments** go through PaymentsService (ADR 0014). It now tells listeners
  when a payment succeeds; ordering confirms the order then.
- **Messages.** The customer gets an SMS when the order is confirmed, ready, on
  its way, rejected or cancelled.
- **Admin app.** Online orders (to do, awaiting payment, completed, cancelled)
  with the next step for each, and Prescription reviews with the uploaded image.
  Branch staff see their branch only. Outlets get a map position in Settings.
- **Storefront.** Shop, product, cart, sign-in, checkout (delivery or
  collection, address with "use my location", prescription upload, way to pay),
  order tracking and account. The staging portal now shows the real shop;
  business ordering stays a preview until P7. `VITE_SHOP_TENANT` names the
  company (default `demo-pharmacy`).
- **Demo.** Branches get coordinates, and a "Pay on delivery or collection"
  method exists while no gateway is connected.

## Not yet (later phases)

Delivery fees and couriers (P8), refunds through the gateway (P8 returns),
online orders in sales reports and the dashboard, order e-mails.
