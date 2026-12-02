import { form, headerLines, pick, reasonOf, render } from '../http';
import type { SmsAdapter } from './sms-adapter';

const sender = { key: 'senderId', label: 'Sender ID', secret: false, required: true, placeholder: 'PharmaPlex' };

/** Termii (Nigeria): POST /api/sms/send. https://developers.termii.com */
const termii: SmsAdapter = {
  info: {
    channel: 'SMS',
    code: 'TERMII',
    label: 'Termii',
    description: 'Nigerian SMS gateway. Use the API key and an approved sender ID from your Termii dashboard.',
    webhooks: false,
    fields: [
      { key: 'apiKey', label: 'API key', secret: true, required: true },
      { ...sender, help: 'Must be approved by Termii' },
      {
        key: 'route',
        label: 'Route',
        secret: false,
        required: false,
        options: ['generic', 'dnd'],
        help: 'dnd reaches numbers on Do-Not-Disturb; needed for one-time codes in Nigeria',
      },
      {
        key: 'baseUrl',
        label: 'Base URL',
        secret: false,
        required: false,
        placeholder: 'https://v3.api.termii.com',
        help: 'Shown on your Termii dashboard',
      },
    ],
  },
  async send(http, { settings, secrets }, msg) {
    const base = (settings.baseUrl || 'https://v3.api.termii.com').replace(/\/$/, '');
    const res = await http.send(`${base}/api/sms/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        api_key: secrets.apiKey,
        to: msg.to.replace(/^\+/, ''),
        from: settings.senderId,
        sms: msg.body,
        type: 'plain',
        channel: settings.route || 'dnd',
      }),
    });
    if (!res.ok) return { ok: false, error: reasonOf(res) };
    return { ok: true, providerRef: String(pick(res.json, 'message_id') ?? '') || null };
  },
};

/** Twilio: POST /2010-04-01/Accounts/{sid}/Messages.json with basic auth. */
const twilio: SmsAdapter = {
  info: {
    channel: 'SMS',
    code: 'TWILIO',
    label: 'Twilio',
    description: 'International SMS. Account SID, auth token and a Twilio number or messaging service.',
    webhooks: false,
    fields: [
      { key: 'accountSid', label: 'Account SID', secret: false, required: true, placeholder: 'AC…' },
      { key: 'authToken', label: 'Auth token', secret: true, required: true },
      {
        key: 'from',
        label: 'From number or MG… service id',
        secret: false,
        required: true,
        placeholder: '+15005550006',
      },
    ],
  },
  async send(http, { settings, secrets }, msg) {
    const sid = settings.accountSid;
    const from = settings.from ?? '';
    const res = await http.send(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid ?? '')}/Messages.json`,
      {
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(`${sid}:${secrets.authToken}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: form({
          To: msg.to,
          Body: msg.body,
          ...(from.startsWith('MG') ? { MessagingServiceSid: from } : { From: from }),
        }),
      },
    );
    if (!res.ok) return { ok: false, error: reasonOf(res) };
    return { ok: true, providerRef: String(pick(res.json, 'sid') ?? '') || null };
  },
};

/** Africa's Talking: POST /version1/messaging; TEST mode uses the sandbox. */
const africasTalking: SmsAdapter = {
  info: {
    channel: 'SMS',
    code: 'AFRICAS_TALKING',
    label: "Africa's Talking",
    description: 'Pan-African SMS. In test mode messages go to the sandbox (username "sandbox").',
    webhooks: false,
    fields: [
      { key: 'username', label: 'Username', secret: false, required: true, placeholder: 'sandbox' },
      { key: 'apiKey', label: 'API key', secret: true, required: true },
      { ...sender, required: false, help: 'Leave empty to use the shared short code' },
    ],
  },
  async send(http, { mode, settings, secrets }, msg) {
    const host = mode === 'LIVE' ? 'api.africastalking.com' : 'api.sandbox.africastalking.com';
    const res = await http.send(`https://${host}/version1/messaging`, {
      method: 'POST',
      headers: {
        apiKey: secrets.apiKey ?? '',
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: form({
        username: settings.username ?? '',
        to: msg.to,
        message: msg.body,
        ...(settings.senderId ? { from: settings.senderId } : {}),
      }),
    });
    const recipient = pick(res.json, 'SMSMessageData.Recipients.0') as
      { status?: string; messageId?: string } | undefined;
    if (!res.ok || (recipient && recipient.status && recipient.status !== 'Success')) {
      return { ok: false, error: recipient?.status ?? reasonOf(res) };
    }
    return { ok: true, providerRef: recipient?.messageId ?? null };
  },
};

/**
 * Any provider with an HTTP API, set up by the owner: URL, method, headers and
 * a body template with {{to}}, {{toDigits}}, {{message}}, {{sender}} and
 * {{secret.<name>}}. Success is a 2xx answer (and the success path's value,
 * when given).
 */
const genericHttp: SmsAdapter = {
  info: {
    channel: 'SMS',
    code: 'GENERIC_HTTP',
    label: 'Any HTTP API',
    description:
      'Connect any SMS provider with an HTTP API. Placeholders: {{to}} (+234…), {{toDigits}} (234…), {{message}}, {{sender}}, {{secret.apiKey}}, {{secret.apiSecret}}.',
    webhooks: false,
    fields: [
      { key: 'url', label: 'URL', secret: false, required: true, placeholder: 'https://api.example.com/sms/send' },
      { key: 'method', label: 'Method', secret: false, required: false, options: ['POST', 'GET'] },
      { key: 'contentType', label: 'Body format', secret: false, required: false, options: ['json', 'form'] },
      {
        key: 'headers',
        label: 'Headers (one per line)',
        secret: false,
        required: false,
        multiline: true,
        placeholder: 'Authorization: Bearer {{secret.apiKey}}',
      },
      {
        key: 'body',
        label: 'Body template',
        secret: false,
        required: false,
        multiline: true,
        placeholder: '{"to":"{{toDigits}}","from":"{{sender}}","text":"{{message}}"}',
      },
      { key: 'senderId', label: 'Sender ID', secret: false, required: false },
      {
        key: 'refPath',
        label: 'Message id in the answer (path)',
        secret: false,
        required: false,
        placeholder: 'data.id',
      },
      { key: 'successPath', label: 'Success flag (path)', secret: false, required: false, placeholder: 'status' },
      { key: 'successValue', label: 'Success value', secret: false, required: false, placeholder: 'success' },
      { key: 'apiKey', label: 'API key', secret: true, required: false },
      { key: 'apiSecret', label: 'API secret', secret: true, required: false },
    ],
  },
  async send(http, { settings, secrets }, msg) {
    const values: Record<string, string> = {
      to: msg.to,
      toDigits: msg.to.replace(/^\+/, ''),
      message: msg.body,
      sender: settings.senderId ?? '',
      ...Object.fromEntries(Object.entries(secrets).map(([k, v]) => [`secret.${k}`, v])),
    };
    const method = settings.method || 'POST';
    const as = settings.contentType === 'form' ? 'form' : 'json';
    const url = render(settings.url ?? '', values, method === 'GET' ? 'form' : 'text');
    const res = await http.send(url, {
      method,
      headers: {
        ...(method === 'GET'
          ? {}
          : { 'content-type': as === 'form' ? 'application/x-www-form-urlencoded' : 'application/json' }),
        ...headerLines(settings.headers, values),
      },
      body: method === 'GET' ? undefined : render(settings.body ?? '', values, as),
    });
    if (!res.ok) return { ok: false, error: reasonOf(res) };
    if (settings.successPath && String(pick(res.json, settings.successPath)) !== (settings.successValue ?? 'true')) {
      return { ok: false, error: `The provider answered ${res.text.slice(0, 200)}` };
    }
    return { ok: true, providerRef: settings.refPath ? String(pick(res.json, settings.refPath) ?? '') || null : null };
  },
};

/** Writes the message to the log only. For trying things out; nothing is sent. */
const log: SmsAdapter = {
  info: {
    channel: 'SMS',
    code: 'LOG',
    label: 'Test log (nothing sent)',
    description:
      'Messages are recorded in the message log but not sent. Useful while a gateway account is being approved.',
    webhooks: false,
    fields: [],
  },
  async send() {
    return { ok: true, providerRef: null };
  },
};

export const SMS_ADAPTERS: readonly SmsAdapter[] = [termii, twilio, africasTalking, genericHttp, log];
export const smsAdapter = (code: string) => SMS_ADAPTERS.find((a) => a.info.code === code);
