# 0014. SMS and payment gateways as plug-ins

- Status: Accepted
- Date: 2026-12-05
- Frozen documents affected: database architecture (`notify.provider_accounts`
  is new; `payment.provider_accounts` stores encrypted secrets instead of a
  secrets-store reference). Requested by the client on 2026-12-04.

## Context

The online shop needs SMS for sign-in codes and online payments. The client
has a Termii account under approval and wants to be able to use any SMS or
payment provider, not one built in.

## Decision

- **Adapters.** Each gateway is an adapter behind one interface:
  `SmsAdapter.send()` (`modules/integrations/sms`) and
  `PaymentAdapter.create() / verify() / webhook()` (`.../payments`). An adapter
  lists its own fields (key, label, secret or not, required, options), and the
  Settings page draws its form from that list, so a new adapter needs no new
  screen.
- **Built in.** SMS: Termii, Twilio, Africa's Talking, Any HTTP API, Test log.
  Payments: Paystack, Flutterwave, Stripe, Any HTTP API, Bank transfer / pay on
  delivery.
- **Any HTTP API.** Connects a provider with no adapter: URL, headers and a
  body template with placeholders (`{{to}}`, `{{message}}`, `{{amountMajor}}`,
  `{{reference}}`, `{{secret.apiKey}}` …), response paths for the message id,
  checkout page and status, and the webhook signature header and algorithm.
  Values are escaped for JSON or forms.
- **Several gateways, in order.** Each has a priority. SMS goes through the
  first active gateway and falls back to the next when one fails. A payment
  uses the first active gateway unless one is chosen.
- **Secrets.** Encrypted with AES-256-GCM before they are stored
  (`secret_ciphertext`), never returned by the API, and kept out of logs. The
  key is `INTEGRATIONS_KEY` when set, otherwise derived from `JWT_SECRET`
  (HKDF). Changing the key means entering the gateway keys again.
- **Payments are confirmed by the gateway.** The intent id is the gateway's
  reference, so a retry never charges twice. Card details stay on the gateway's
  hosted page. A payment becomes SUCCEEDED only when `verify()` returns paid with
  the same amount and currency. Webhooks (`/api/v1/payments/webhooks/:tenant/:account`,
  no sign-in) are checked by signature, stored once per event, and then
  verified with the gateway. A bad signature gets 401; a failed check gets 500
  so the gateway retries.
- **Messages log.** Every SMS attempt is in `notify.messages`; sign-in codes
  are stored masked.
- **Demo.** While the demo company has no real SMS gateway, sign-in codes are
  shown on screen. Once one is added, they are only sent by SMS. Connected
  gateways survive Reset demo.

## Adding an adapter

1. Write it in `sms/sms-adapters.ts` or `payments/payment-adapters.ts`
   (`info` with its fields, then `send` or `create`/`verify`/`webhook`).
2. Add it to `SMS_ADAPTERS` or `PAYMENT_ADAPTERS`.
3. Add a test with the recorded HTTP calls (see `test/integrations.test.ts`).

## Consequences

- API: `/api/v1/integrations` (list, add, change, switch off, test, message log),
  `/api/v1/payments/intents` (create, list, verify, mark paid), and webhooks.
- Function `integrations.manage` (owner). Payment intents use `payments.reconcile`
  (owner, accountant). Permission map version 4.
- P6 checkout calls `PaymentsService.create()` and `NotifyService.sendSms()`.
