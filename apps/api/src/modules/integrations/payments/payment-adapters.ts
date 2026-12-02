import { createHmac, timingSafeEqual } from 'node:crypto';
import { form, headerLines, pick, reasonOf, render } from '../http';
import { major, type PaymentAdapter, toMinor, type WebhookEvent } from './payment-adapter';

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const parse = (raw: string): Record<string, unknown> => {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
};
const invalid = (eventId = ''): WebhookEvent => ({
  valid: false,
  eventId,
  reference: null,
  providerRef: null,
  status: null,
});

/** Paystack: hosted checkout via /transaction/initialize; webhooks signed with HMAC-SHA512 of the secret key. */
const paystack: PaymentAdapter = {
  info: {
    channel: 'PAYMENT',
    code: 'PAYSTACK',
    label: 'Paystack',
    description: 'Cards, bank transfer and USSD in Nigeria, Ghana, Kenya and South Africa. Test keys start sk_test_.',
    webhooks: true,
    fields: [
      { key: 'secretKey', label: 'Secret key', secret: true, required: true, placeholder: 'sk_test_…' },
      { key: 'publicKey', label: 'Public key', secret: false, required: false, placeholder: 'pk_test_…' },
    ],
  },
  async create(http, { secrets }, p) {
    const res = await http.send('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: { authorization: `Bearer ${secrets.secretKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: p.email,
        amount: p.amountMinor.toString(),
        currency: p.currency,
        reference: p.reference,
        callback_url: p.returnUrl,
        metadata: { description: p.description },
      }),
    });
    if (!res.ok) return { ok: false, error: reasonOf(res) };
    return {
      ok: true,
      checkoutUrl: String(pick(res.json, 'data.authorization_url') ?? '') || null,
      providerRef: String(pick(res.json, 'data.reference') ?? p.reference),
    };
  },
  async verify(http, { secrets }, { reference }) {
    const res = await http.send(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { authorization: `Bearer ${secrets.secretKey}` },
    });
    if (!res.ok) return { ok: false, error: reasonOf(res) };
    const status = String(pick(res.json, 'data.status'));
    const amount = pick(res.json, 'data.amount');
    return {
      ok: true,
      status:
        status === 'success'
          ? 'SUCCEEDED'
          : ['failed', 'abandoned', 'reversed'].includes(status)
            ? 'FAILED'
            : 'PENDING',
      amountMinor: amount == null ? null : BigInt(String(amount)),
      currency: (pick(res.json, 'data.currency') as string | undefined) ?? null,
    };
  },
  webhook({ secrets }, raw, headers) {
    const body = parse(raw);
    const eventId = `${String(body.event)}:${String(pick(body, 'data.id'))}`;
    const sig = headers['x-paystack-signature'] ?? '';
    const expected = createHmac('sha512', secrets.secretKey ?? '')
      .update(raw)
      .digest('hex');
    if (!secrets.secretKey || !same(sig, expected)) return invalid(eventId);
    const reference = (pick(body, 'data.reference') as string | undefined) ?? null;
    return {
      valid: true,
      eventId,
      reference,
      providerRef: reference,
      status: body.event === 'charge.success' ? 'SUCCEEDED' : body.event === 'charge.failed' ? 'FAILED' : null,
    };
  },
};

/** Flutterwave: /v3/payments hosted link; webhooks carry the secret hash you set in the dashboard. */
const flutterwave: PaymentAdapter = {
  info: {
    channel: 'PAYMENT',
    code: 'FLUTTERWAVE',
    label: 'Flutterwave',
    description:
      'Cards, bank transfer, USSD and mobile money across Africa. Set a secret hash for webhooks in the dashboard.',
    webhooks: true,
    fields: [
      { key: 'secretKey', label: 'Secret key', secret: true, required: true, placeholder: 'FLWSECK_TEST-…' },
      { key: 'secretHash', label: 'Webhook secret hash', secret: true, required: true },
      { key: 'publicKey', label: 'Public key', secret: false, required: false },
    ],
  },
  async create(http, { secrets }, p) {
    const res = await http.send('https://api.flutterwave.com/v3/payments', {
      method: 'POST',
      headers: { authorization: `Bearer ${secrets.secretKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        tx_ref: p.reference,
        amount: major(p.amountMinor),
        currency: p.currency,
        redirect_url: p.returnUrl,
        customer: { email: p.email, phonenumber: p.phone, name: p.name },
        customizations: { title: p.description },
      }),
    });
    if (!res.ok) return { ok: false, error: reasonOf(res) };
    return { ok: true, checkoutUrl: String(pick(res.json, 'data.link') ?? '') || null, providerRef: null };
  },
  async verify(http, { secrets }, { reference }) {
    const res = await http.send(
      `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`,
      { headers: { authorization: `Bearer ${secrets.secretKey}` } },
    );
    if (!res.ok) return { ok: false, error: reasonOf(res) };
    const status = String(pick(res.json, 'data.status'));
    return {
      ok: true,
      status: status === 'successful' ? 'SUCCEEDED' : status === 'failed' ? 'FAILED' : 'PENDING',
      amountMinor: toMinor(pick(res.json, 'data.amount')),
      currency: (pick(res.json, 'data.currency') as string | undefined) ?? null,
    };
  },
  webhook({ secrets }, raw, headers) {
    const body = parse(raw);
    const eventId = `${String(body.event ?? body.type)}:${String(pick(body, 'data.id'))}`;
    if (!secrets.secretHash || !same(headers['verif-hash'] ?? '', secrets.secretHash)) return invalid(eventId);
    const status = String(pick(body, 'data.status'));
    return {
      valid: true,
      eventId,
      reference: (pick(body, 'data.tx_ref') as string | undefined) ?? null,
      providerRef: String(pick(body, 'data.id') ?? '') || null,
      status: status === 'successful' ? 'SUCCEEDED' : status === 'failed' ? 'FAILED' : null,
    };
  },
};

/** Stripe Checkout: card payments worldwide; webhooks signed with the endpoint's whsec_ secret. */
const stripe: PaymentAdapter = {
  info: {
    channel: 'PAYMENT',
    code: 'STRIPE',
    label: 'Stripe',
    description: 'Card payments worldwide (USD, EUR, GBP …). Add a webhook for checkout.session.completed.',
    webhooks: true,
    fields: [
      { key: 'secretKey', label: 'Secret key', secret: true, required: true, placeholder: 'sk_test_…' },
      { key: 'webhookSecret', label: 'Webhook signing secret', secret: true, required: true, placeholder: 'whsec_…' },
    ],
  },
  async create(http, { secrets }, p) {
    const res = await http.send('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${secrets.secretKey}`,
        'content-type': 'application/x-www-form-urlencoded',
        'idempotency-key': p.reference,
      },
      body: form({
        mode: 'payment',
        success_url: p.returnUrl,
        cancel_url: p.returnUrl,
        client_reference_id: p.reference,
        customer_email: p.email,
        'metadata[intent_id]': p.reference,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': p.currency.toLowerCase(),
        'line_items[0][price_data][unit_amount]': p.amountMinor.toString(),
        'line_items[0][price_data][product_data][name]': p.description,
      }),
    });
    if (!res.ok) return { ok: false, error: reasonOf(res) };
    return {
      ok: true,
      checkoutUrl: String(pick(res.json, 'url') ?? '') || null,
      providerRef: String(pick(res.json, 'id') ?? '') || null,
    };
  },
  async verify(http, { secrets }, { providerRef }) {
    if (!providerRef) return { ok: false, error: 'No Stripe session for this payment' };
    const res = await http.send(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(providerRef)}`, {
      headers: { authorization: `Bearer ${secrets.secretKey}` },
    });
    if (!res.ok) return { ok: false, error: reasonOf(res) };
    const paid = pick(res.json, 'payment_status') === 'paid';
    const expired = pick(res.json, 'status') === 'expired';
    const amount = pick(res.json, 'amount_total');
    return {
      ok: true,
      status: paid ? 'SUCCEEDED' : expired ? 'FAILED' : 'PENDING',
      amountMinor: amount == null ? null : BigInt(String(amount)),
      currency: String(pick(res.json, 'currency') ?? '').toUpperCase() || null,
    };
  },
  webhook({ secrets }, raw, headers) {
    const body = parse(raw);
    const eventId = String(body.id ?? '');
    const parts = Object.fromEntries(
      (headers['stripe-signature'] ?? '').split(',').map((kv) => kv.split('=') as [string, string]),
    );
    const t = Number(parts.t);
    const expected = createHmac('sha256', secrets.webhookSecret ?? '')
      .update(`${parts.t}.${raw}`)
      .digest('hex');
    const fresh = Number.isFinite(t) && Math.abs(Date.now() / 1000 - t) < 300;
    if (!secrets.webhookSecret || !fresh || !same(parts.v1 ?? '', expected)) return invalid(eventId);
    const session = pick(body, 'data.object') as Record<string, unknown> | undefined;
    return {
      valid: true,
      eventId,
      reference: (session?.client_reference_id as string | undefined) ?? null,
      providerRef: (session?.id as string | undefined) ?? null,
      status:
        body.type === 'checkout.session.completed' && session?.payment_status === 'paid'
          ? 'SUCCEEDED'
          : body.type === 'checkout.session.expired'
            ? 'FAILED'
            : null,
    };
  },
};

/**
 * Any gateway with an HTTP API, set up by the owner. Placeholders in URLs,
 * headers and bodies: {{reference}}, {{providerRef}}, {{amount}} (minor
 * units), {{amountMajor}}, {{currency}}, {{email}}, {{phone}}, {{name}},
 * {{description}}, {{returnUrl}}, {{secret.apiKey}}.
 */
const genericHttp: PaymentAdapter = {
  info: {
    channel: 'PAYMENT',
    code: 'GENERIC_HTTP',
    label: 'Any HTTP API',
    description:
      'Connect any gateway with a hosted checkout page. Placeholders: {{reference}}, {{providerRef}}, {{amount}} (cents), {{amountMajor}}, {{currency}}, {{email}}, {{returnUrl}}, {{secret.apiKey}}.',
    webhooks: true,
    fields: [
      { key: 'createUrl', label: 'Create payment URL', secret: false, required: true },
      {
        key: 'headers',
        label: 'Headers (one per line)',
        secret: false,
        required: false,
        multiline: true,
        placeholder: 'Authorization: Bearer {{secret.apiKey}}',
      },
      {
        key: 'createBody',
        label: 'Create body (JSON template)',
        secret: false,
        required: true,
        multiline: true,
        placeholder:
          '{"amount":"{{amountMajor}}","currency":"{{currency}}","reference":"{{reference}}","email":"{{email}}","callback":"{{returnUrl}}"}',
      },
      {
        key: 'checkoutUrlPath',
        label: 'Checkout page in the answer (path)',
        secret: false,
        required: true,
        placeholder: 'data.link',
      },
      { key: 'refPath', label: 'Gateway reference in the answer (path)', secret: false, required: false },
      {
        key: 'verifyUrl',
        label: 'Verify URL',
        secret: false,
        required: false,
        placeholder: 'https://api.example.com/payments/{{reference}}',
      },
      { key: 'statusPath', label: 'Status (path)', secret: false, required: false, placeholder: 'data.status' },
      { key: 'successValue', label: 'Paid when status is', secret: false, required: false, placeholder: 'successful' },
      { key: 'amountPath', label: 'Amount paid (path)', secret: false, required: false },
      { key: 'amountUnits', label: 'Amount is in', secret: false, required: false, options: ['major', 'minor'] },
      {
        key: 'signatureHeader',
        label: 'Webhook signature header',
        secret: false,
        required: false,
        placeholder: 'x-signature',
      },
      {
        key: 'signatureAlgo',
        label: 'Signature',
        secret: false,
        required: false,
        options: ['hmac-sha256', 'hmac-sha512', 'equals'],
      },
      {
        key: 'referencePath',
        label: 'Our reference in webhooks (path)',
        secret: false,
        required: false,
        placeholder: 'data.reference',
      },
      { key: 'eventIdPath', label: 'Event id in webhooks (path)', secret: false, required: false, placeholder: 'id' },
      { key: 'apiKey', label: 'API key', secret: true, required: false },
      { key: 'webhookSecret', label: 'Webhook secret', secret: true, required: false },
    ],
  },
  async create(http, { settings, secrets }, p) {
    const values = valuesOf(p, null, secrets);
    const res = await http.send(render(settings.createUrl ?? '', values), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headerLines(settings.headers, values) },
      body: render(settings.createBody ?? '', values, 'json'),
    });
    if (!res.ok) return { ok: false, error: reasonOf(res) };
    return {
      ok: true,
      checkoutUrl: String(pick(res.json, settings.checkoutUrlPath ?? '') ?? '') || null,
      providerRef: settings.refPath ? String(pick(res.json, settings.refPath) ?? '') || null : null,
    };
  },
  async verify(http, { settings, secrets }, { reference, providerRef }) {
    if (!settings.verifyUrl) return { ok: false, error: 'No verify URL set' };
    const values = { reference, providerRef: providerRef ?? '', ...secretValues(secrets) };
    const res = await http.send(render(settings.verifyUrl, values, 'form'), {
      headers: headerLines(settings.headers, values),
    });
    if (!res.ok) return { ok: false, error: reasonOf(res) };
    const status = String(pick(res.json, settings.statusPath ?? 'status'));
    const amount = settings.amountPath ? pick(res.json, settings.amountPath) : null;
    return {
      ok: true,
      status:
        status === (settings.successValue || 'success')
          ? 'SUCCEEDED'
          : /fail|cancel|declin/i.test(status)
            ? 'FAILED'
            : 'PENDING',
      amountMinor: amount == null ? null : settings.amountUnits === 'minor' ? BigInt(String(amount)) : toMinor(amount),
      currency: null,
    };
  },
  webhook({ settings, secrets }, raw, headers) {
    const body = parse(raw);
    const eventId = String(pick(body, settings.eventIdPath || 'id') ?? '') || raw.length.toString(16);
    const sig = headers[(settings.signatureHeader || 'x-signature').toLowerCase()] ?? '';
    const secret = secrets.webhookSecret ?? '';
    const algo = settings.signatureAlgo || 'hmac-sha256';
    const expected =
      algo === 'equals'
        ? secret
        : createHmac(algo === 'hmac-sha512' ? 'sha512' : 'sha256', secret)
            .update(raw)
            .digest('hex');
    if (!secret || !same(sig.replace(/^sha(256|512)=/, ''), expected)) return invalid(eventId);
    const status = String(pick(body, settings.statusPath ?? 'status'));
    return {
      valid: true,
      eventId,
      reference: (pick(body, settings.referencePath || 'reference') as string | undefined) ?? null,
      providerRef: null,
      status:
        status === (settings.successValue || 'success')
          ? 'SUCCEEDED'
          : /fail|cancel|declin/i.test(status)
            ? 'FAILED'
            : null,
    };
  },
};

/** No gateway: bank transfer or pay on delivery. A staff member marks the payment received. */
const manual: PaymentAdapter = {
  info: {
    channel: 'PAYMENT',
    code: 'MANUAL',
    label: 'Bank transfer or pay on delivery',
    description: 'No gateway. The shopper sees your instructions; the accountant marks the payment received.',
    webhooks: false,
    fields: [
      {
        key: 'instructions',
        label: 'Instructions for the shopper',
        secret: false,
        required: true,
        multiline: true,
        placeholder: 'Pay to Demo Pharmacy Ltd, Bank …, account …, quoting your order number.',
      },
    ],
  },
  async create() {
    return { ok: true, checkoutUrl: null, providerRef: null };
  },
  async verify() {
    return { ok: true, status: 'PENDING', amountMinor: null, currency: null };
  },
  webhook() {
    return invalid();
  },
};

const secretValues = (secrets: Record<string, string>) =>
  Object.fromEntries(Object.entries(secrets).map(([k, v]) => [`secret.${k}`, v]));

function valuesOf(
  p: Parameters<PaymentAdapter['create']>[2],
  providerRef: string | null,
  secrets: Record<string, string>,
) {
  return {
    reference: p.reference,
    providerRef: providerRef ?? '',
    amount: p.amountMinor.toString(),
    amountMajor: major(p.amountMinor),
    currency: p.currency,
    email: p.email,
    phone: p.phone ?? '',
    name: p.name ?? '',
    description: p.description,
    returnUrl: p.returnUrl,
    ...secretValues(secrets),
  };
}

export const PAYMENT_ADAPTERS: readonly PaymentAdapter[] = [paystack, flutterwave, stripe, genericHttp, manual];
export const paymentAdapter = (code: string) => PAYMENT_ADAPTERS.find((a) => a.info.code === code);
