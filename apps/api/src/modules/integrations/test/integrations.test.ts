import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { IntegrationsDto, PaymentIntentDto, ProviderAccountDto, TestResult } from '@pharmaplex/contracts';
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../bootstrap';
import { loadConfig } from '../../../config';
import { PrismaService } from '../../../prisma/prisma.service';
import { resetDemo } from '../../../seed/reset-demo';
import { DEMO_TENANT_SLUG } from '../../../seed/seed-demo';
import { type HttpResponse, ProviderHttp } from '../http';
import { paymentAdapter } from '../payments/payment-adapters';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', REDIS_URL: '' });
let app: NestFastifyApplication;
let prisma: PrismaService;
let owner: string;
let cashier: string;
let accountant: string;

type Call = { url: string; method: string; headers: Record<string, string>; body?: string };
let calls: Call[] = [];
let answer: (c: Call) => Partial<HttpResponse> & { json?: unknown } = () => ({ status: 200, json: {} });

async function token(email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { tenant: DEMO_TENANT_SLUG, email: `${email}@demo.pharmaplex.ng`, password: 'Demo@2026!' },
  });
  return (res.json() as { accessToken: string }).accessToken;
}
const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, auth: string | null, payload?: object) =>
  app.inject({ method, url, payload, headers: auth ? { authorization: `Bearer ${auth}` } : {} });
const data = <T>(res: { json(): unknown }) => (res.json() as { data: T }).data;

beforeAll(async () => {
  app = await createApp(config);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = app.get(PrismaService);
  await resetDemo(prisma, 'Demo@2026!');
  // A reset keeps connected gateways; start this file with none.
  const t = await prisma.tenant.findUniqueOrThrow({ where: { slug: DEMO_TENANT_SLUG } });
  await prisma.notifyMessage.deleteMany({ where: { tenantId: t.id } });
  await prisma.webhookReceipt.deleteMany({ where: { tenantId: t.id } });
  await prisma.paymentIntent.deleteMany({ where: { tenantId: t.id } });
  await prisma.notifyProviderAccount.deleteMany({ where: { tenantId: t.id } });
  await prisma.paymentProviderAccount.deleteMany({ where: { tenantId: t.id } });
  // No real gateway is called: every outbound request is recorded and answered here.
  const http = app.get(ProviderHttp);
  http.send = async (url, init = {}) => {
    const c = { url, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body };
    calls.push(c);
    const a = answer(c);
    const status = a.status ?? 200;
    return { status, ok: status < 300, json: a.json ?? null, text: JSON.stringify(a.json ?? '') };
  };
  [owner, cashier, accountant] = await Promise.all([token('owner'), token('cashier'), token('accountant')]);
}, 180_000);

beforeEach(() => {
  calls = [];
  answer = () => ({ status: 200, json: {} });
});

afterAll(async () => {
  await app?.close();
});

const save = (body: object, id?: string, channel = 'sms') =>
  id
    ? call('PUT', `/api/v1/integrations/${channel}/${id}`, owner, body)
    : call('POST', '/api/v1/integrations', owner, body);

describe('the plug-in list', () => {
  it('offers every SMS and payment adapter, with their fields, to the owner only', async () => {
    const res = data<IntegrationsDto>(await call('GET', '/api/v1/integrations', owner));
    const codes = (ch: string) => res.providers.filter((p) => p.channel === ch).map((p) => p.code);
    expect(codes('SMS')).toEqual(['TERMII', 'TWILIO', 'AFRICAS_TALKING', 'GENERIC_HTTP', 'LOG']);
    expect(codes('PAYMENT')).toEqual(['PAYSTACK', 'FLUTTERWAVE', 'STRIPE', 'GENERIC_HTTP', 'MANUAL']);
    expect(res.providers.find((p) => p.code === 'TERMII')!.fields.find((f) => f.key === 'apiKey')!.secret).toBe(true);
    expect((await call('GET', '/api/v1/integrations', cashier)).statusCode).toBe(403);
  });
});

describe('SMS gateways', () => {
  let termiiId: string;

  it('keeps API keys encrypted and never sends them back', async () => {
    const termii = { channel: 'SMS', provider: 'TERMII', displayName: 'Termii', settings: { senderId: 'PharmaPlex' } };
    expect((await save(termii)).statusCode).toBe(400);
    const res = await save({
      ...termii,
      secrets: { apiKey: 'TL-secret-123' },
      settings: { senderId: 'PharmaPlex', route: 'dnd' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.body).not.toContain('TL-secret-123');
    const a = data<ProviderAccountDto>(res);
    termiiId = a.id;
    expect(a).toMatchObject({ secretsSet: { apiKey: true }, settings: { senderId: 'PharmaPlex', route: 'dnd' } });
    const row = await prisma.notifyProviderAccount.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.secretCiphertext).toMatch(/^v1:/);
    expect(row.secretCiphertext).not.toContain('TL-secret');

    // Saving again without secrets keeps them; an empty value clears a required one.
    expect(
      data<ProviderAccountDto>(await save({ ...termii, displayName: 'Termii main' }, a.id)).secretsSet.apiKey,
    ).toBe(true);
    expect((await save({ ...termii, secrets: { apiKey: '' } }, a.id)).statusCode).toBe(400);
  });

  it('sends a test message the way Termii expects', async () => {
    answer = () => ({ status: 200, json: { message_id: 'T-1', message: 'Successfully Sent' } });
    const r = data<TestResult>(
      await call('POST', `/api/v1/integrations/sms/${termiiId}/test`, owner, { to: '0803 123 4567' }),
    );
    expect(r).toMatchObject({ ok: true, providerRef: 'T-1' });
    expect(calls[0]!.url).toBe('https://v3.api.termii.com/api/sms/send');
    expect(JSON.parse(calls[0]!.body!)).toMatchObject({
      api_key: 'TL-secret-123',
      to: '2348031234567',
      from: 'PharmaPlex',
      channel: 'dnd',
      type: 'plain',
    });
  });

  it('falls back to the next gateway when the first one fails, and logs both', async () => {
    await save({ channel: 'SMS', provider: 'LOG', displayName: 'Backup log', priority: 20 });
    answer = () => ({ status: 500, json: { message: 'Insufficient balance' } });
    const res = await call('POST', '/api/v1/otp/request', null, {
      tenant: DEMO_TENANT_SLUG,
      phone: '0803 123 4567',
      purpose: 'SIGN_IN',
    });
    expect(res.statusCode).toBe(201);
    const msgs = await prisma.notifyMessage.findMany({
      where: { templateKey: 'otp.code' },
      orderBy: { createdAt: 'asc' },
    });
    expect(msgs.map((m) => [m.provider, m.status])).toEqual([
      ['TERMII', 'FAILED'],
      ['LOG', 'SENT'],
    ]);
    expect(msgs[0]!.error).toContain('Insufficient balance');
    // The code never reaches the log
    const { devCode } = data<{ devCode: string }>(res);
    for (const m of msgs) expect(m.bodyRendered).not.toContain(devCode);
    expect(JSON.parse(calls[0]!.body!).sms).toContain(devCode);
  });

  it('connects any HTTP API from a template, escaping the message safely', async () => {
    const a = data<ProviderAccountDto>(
      await save({
        channel: 'SMS',
        provider: 'GENERIC_HTTP',
        displayName: 'Other gateway',
        settings: {
          url: 'https://sms.example.com/send',
          headers: 'Authorization: Bearer {{secret.apiKey}}',
          body: '{"to":"{{toDigits}}","text":"{{message}}"}',
          refPath: 'data.id',
          successPath: 'status',
          successValue: 'ok',
        },
        secrets: { apiKey: 'K-9' },
      }),
    );
    answer = () => ({ status: 200, json: { status: 'ok', data: { id: 'G-7' } } });
    const r = data<TestResult>(
      await call('POST', `/api/v1/integrations/sms/${a.id}/test`, owner, { to: '+447700900123' }),
    );
    expect(r).toMatchObject({ ok: true, providerRef: 'G-7' });
    expect(calls[0]!.headers.Authorization).toBe('Bearer K-9');
    expect(JSON.parse(calls[0]!.body!)).toEqual({
      to: '447700900123',
      text: 'Test message from Demo Pharmacy Ltd on PharmaPlex.',
    });

    answer = () => ({ status: 200, json: { status: 'queued-failed' } });
    expect(
      data<TestResult>(await call('POST', `/api/v1/integrations/sms/${a.id}/test`, owner, { to: '+447700900123' })).ok,
    ).toBe(false);
  });
});

describe('payment gateways', () => {
  let paystackId: string;
  const secret = 'sk_test_abc';
  const sign = (raw: string) => createHmac('sha512', secret).update(raw).digest('hex');
  const webhook = (raw: string, signature: string) =>
    app.inject({
      method: 'POST',
      url: `/api/v1/payments/webhooks/${DEMO_TENANT_SLUG}/${paystackId}`,
      payload: raw,
      headers: { 'content-type': 'application/json', 'x-paystack-signature': signature },
    });
  const newIntent = async (amount = '2500') => {
    answer = (c) => ({
      status: 200,
      json: {
        status: true,
        data: { authorization_url: 'https://checkout.paystack.com/abc', reference: JSON.parse(c.body!).reference },
      },
    });
    return data<PaymentIntentDto>(
      await call('POST', '/api/v1/payments/intents', accountant, {
        purpose: 'ORDER',
        sourceRef: 'ORD-1',
        amountKobo: amount,
        customerEmail: 'mary@example.com',
        returnUrl: 'https://shop.example.com/return',
      }),
    );
  };

  it('starts a payment on the gateway’s hosted page, with our id as the reference', async () => {
    const res = await save({
      channel: 'PAYMENT',
      provider: 'PAYSTACK',
      displayName: 'Paystack',
      secrets: { secretKey: secret },
    });
    const a = data<ProviderAccountDto>(res);
    paystackId = a.id;
    expect(a.webhookPath).toBe(`/api/v1/payments/webhooks/${DEMO_TENANT_SLUG}/${a.id}`);

    const intent = await newIntent();
    expect(intent).toMatchObject({
      status: 'PENDING',
      checkoutUrl: 'https://checkout.paystack.com/abc',
      currency: 'USD',
    });
    const sent = JSON.parse(calls[0]!.body!);
    expect(sent).toMatchObject({ amount: '2500', currency: 'USD', reference: intent.id, email: 'mary@example.com' });
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${secret}`);
    expect((await call('POST', '/api/v1/payments/intents', cashier, {})).statusCode).toBe(403);
  });

  it('accepts only signed webhooks, confirms with the gateway, and ignores repeats', async () => {
    const intent = await newIntent();
    const raw = JSON.stringify({ event: 'charge.success', data: { id: 991, reference: intent.id, amount: 2500 } });

    expect((await webhook(raw, 'forged')).statusCode).toBe(401);
    expect((await call('GET', `/api/v1/payments/intents/${intent.id}`, accountant)).json().data.status).toBe('PENDING');

    answer = () => ({ status: 200, json: { data: { status: 'success', amount: 2500, currency: 'USD' } } });
    const ok = await webhook(raw, sign(raw));
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ received: true, outcome: 'SUCCEEDED' });
    expect(calls.at(-1)!.url).toBe(`https://api.paystack.co/transaction/verify/${intent.id}`);
    expect((await call('GET', `/api/v1/payments/intents/${intent.id}`, accountant)).json().data.status).toBe(
      'SUCCEEDED',
    );

    expect((await webhook(raw, sign(raw))).json()).toEqual({ received: true, outcome: 'duplicate' });
  });

  it('never marks a payment paid when the gateway reports a different amount', async () => {
    const intent = await newIntent('9900');
    const raw = JSON.stringify({ event: 'charge.success', data: { id: 992, reference: intent.id } });
    answer = () => ({ status: 200, json: { data: { status: 'success', amount: 100, currency: 'USD' } } });
    expect((await webhook(raw, sign(raw))).json().outcome).toBe('AMOUNT_MISMATCH');
    expect((await call('GET', `/api/v1/payments/intents/${intent.id}`, accountant)).json().data.status).toBe('PENDING');
  });

  it('lets the accountant mark a bank transfer received', async () => {
    const m = data<ProviderAccountDto>(
      await save({
        channel: 'PAYMENT',
        provider: 'MANUAL',
        displayName: 'Bank transfer',
        priority: 50,
        settings: { instructions: 'Pay to …' },
      }),
    );
    const intent = data<PaymentIntentDto>(
      await call('POST', '/api/v1/payments/intents', accountant, {
        purpose: 'ORDER',
        sourceRef: 'ORD-2',
        amountKobo: '1000',
        customerEmail: 'a@example.com',
        returnUrl: 'https://shop.example.com/r',
        providerAccountId: m.id,
      }),
    );
    expect(intent).toMatchObject({ status: 'PENDING', checkoutUrl: null, provider: 'MANUAL' });
    expect(
      data<PaymentIntentDto>(await call('POST', `/api/v1/payments/intents/${intent.id}/mark-paid`, accountant)).status,
    ).toBe('SUCCEEDED');
  });

  it('keeps connected gateways through a demo reset', async () => {
    await resetDemo(prisma, 'Demo@2026!');
    const t = await prisma.tenant.findUniqueOrThrow({ where: { slug: DEMO_TENANT_SLUG } });
    const kept = await prisma.paymentProviderAccount.findMany({ where: { tenantId: t.id } });
    expect(kept.map((k) => k.provider).sort()).toEqual(['MANUAL', 'PAYSTACK']);
    expect(kept.find((k) => k.provider === 'PAYSTACK')!.secretCiphertext).toMatch(/^v1:/);
  }, 120_000);

  it('checks Stripe and Flutterwave signatures', () => {
    const cfg = (secrets: Record<string, string>) => ({ mode: 'TEST' as const, settings: {}, secrets });
    const raw = JSON.stringify({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_1', client_reference_id: 'ref-1', payment_status: 'paid' } },
    });
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac('sha256', 'whsec_x').update(`${t}.${raw}`).digest('hex');
    const stripe = paymentAdapter('STRIPE')!;
    expect(
      stripe.webhook(cfg({ webhookSecret: 'whsec_x' }), raw, { 'stripe-signature': `t=${t},v1=${v1}` }),
    ).toMatchObject({
      valid: true,
      reference: 'ref-1',
      status: 'SUCCEEDED',
    });
    const old = t - 3600;
    const v1old = createHmac('sha256', 'whsec_x').update(`${old}.${raw}`).digest('hex');
    expect(
      stripe.webhook(cfg({ webhookSecret: 'whsec_x' }), raw, { 'stripe-signature': `t=${old},v1=${v1old}` }).valid,
    ).toBe(false);

    const fw = paymentAdapter('FLUTTERWAVE')!;
    const fraw = JSON.stringify({ event: 'charge.completed', data: { id: 5, tx_ref: 'ref-2', status: 'successful' } });
    expect(fw.webhook(cfg({ secretHash: 'h1' }), fraw, { 'verif-hash': 'h1' })).toMatchObject({
      valid: true,
      reference: 'ref-2',
    });
    expect(fw.webhook(cfg({ secretHash: 'h1' }), fraw, { 'verif-hash': 'nope' }).valid).toBe(false);
  });
});
