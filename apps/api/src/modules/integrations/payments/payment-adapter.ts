import type { ProviderInfo } from '@pharmaplex/contracts';
import type { ProviderHttp } from '../http';

export interface PaymentConfig {
  mode: 'TEST' | 'LIVE';
  settings: Record<string, string>;
  secrets: Record<string, string>;
}

export interface NewPayment {
  /** Our payment intent id: sent as the gateway's reference, so a retry never charges twice */
  reference: string;
  amountMinor: bigint;
  currency: string;
  email: string;
  phone?: string;
  name?: string;
  description: string;
  returnUrl: string;
}

export type Created =
  { ok: true; checkoutUrl: string | null; providerRef: string | null } | { ok: false; error: string };

export type Verified =
  | { ok: true; status: 'SUCCEEDED' | 'PENDING' | 'FAILED'; amountMinor: bigint | null; currency: string | null }
  | { ok: false; error: string };

export interface WebhookEvent {
  valid: boolean;
  /** Unique per event, so a repeated webhook is ignored */
  eventId: string;
  /** Our intent id, when the gateway sends it back */
  reference: string | null;
  providerRef: string | null;
  /** What the event says happened; the payment is then checked with verify() */
  status: 'SUCCEEDED' | 'FAILED' | null;
}

/**
 * A payment gateway plug-in. Card details never touch PharmaPlex: create()
 * returns the gateway's hosted checkout page. verify() asks the gateway what
 * happened; webhooks are checked by signature and then verified again, so a
 * forged or replayed webhook cannot mark an order paid. To add a gateway,
 * write an adapter and add it to PAYMENT_ADAPTERS, or connect it without code
 * through GENERIC_HTTP.
 */
export interface PaymentAdapter {
  info: ProviderInfo;
  create(http: ProviderHttp, config: PaymentConfig, payment: NewPayment): Promise<Created>;
  verify(
    http: ProviderHttp,
    config: PaymentConfig,
    ref: { reference: string; providerRef: string | null },
  ): Promise<Verified>;
  webhook(config: PaymentConfig, rawBody: string, headers: Record<string, string | undefined>): WebhookEvent;
}

/** Major units as a string for gateways that want "12.50". Every supported currency has two decimals. */
export const major = (minor: bigint) => {
  const s = minor.toString().padStart(3, '0');
  return `${s.slice(0, -2)}.${s.slice(-2)}`;
};
/** "12.5" or 12.5 → 1250n */
export const toMinor = (v: unknown): bigint | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? BigInt(Math.round(n * 100)) : null;
};
