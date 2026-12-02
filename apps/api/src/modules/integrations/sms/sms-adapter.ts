import type { ProviderInfo } from '@pharmaplex/contracts';
import type { ProviderHttp } from '../http';

export interface SmsConfig {
  mode: 'TEST' | 'LIVE';
  settings: Record<string, string>;
  secrets: Record<string, string>;
}

export interface SmsMessage {
  /** E.164, for example +2348031234567 */
  to: string;
  body: string;
}

export type SmsResult = { ok: true; providerRef: string | null } | { ok: false; error: string };

/**
 * An SMS gateway plug-in. To add a provider: write an adapter, describe its
 * fields in `info`, and add it to SMS_ADAPTERS. Anything with an HTTP API can
 * also be connected without code through GENERIC_HTTP.
 */
export interface SmsAdapter {
  info: ProviderInfo;
  send(http: ProviderHttp, config: SmsConfig, message: SmsMessage): Promise<SmsResult>;
}
