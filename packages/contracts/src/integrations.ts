// Provider plug-ins (ADR 0014): SMS gateways and online payment gateways the
// owner connects in Settings → Integrations. Each provider is an adapter that
// describes its own fields, so the admin app draws its form from this list.
// "Any HTTP API" (GENERIC_HTTP) connects a provider PharmaPlex has no adapter for.

import { z } from 'zod';

export const INTEGRATION_CHANNELS = ['SMS', 'PAYMENT'] as const;
export const integrationChannelSchema = z.enum(INTEGRATION_CHANNELS);
export type IntegrationChannel = z.infer<typeof integrationChannelSchema>;

export const integrationModeSchema = z.enum(['TEST', 'LIVE']);

/** One field an adapter needs: shown in the form; secret fields are never sent back. */
export interface ProviderField {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  help?: string;
  placeholder?: string;
  /** multiline text (templates, header lists) */
  multiline?: boolean;
  options?: string[];
}

export interface ProviderInfo {
  channel: IntegrationChannel;
  code: string;
  label: string;
  description: string;
  fields: ProviderField[];
  /** Payment adapters that receive webhooks */
  webhooks: boolean;
}

const fieldValues = z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,40}$/), z.string().max(4000));

export const saveProviderAccountSchema = z.object({
  channel: integrationChannelSchema,
  provider: z.string().regex(/^[A-Z][A-Z0-9_]{1,40}$/),
  displayName: z.string().trim().min(2).max(60),
  mode: integrationModeSchema.default('TEST'),
  /** Plain settings (sender id, URLs, templates) */
  settings: fieldValues.default({}),
  /** Secret fields to set. A field left out keeps its saved value; an empty string clears it. */
  secrets: fieldValues.default({}),
  /** Lower goes first; the first active one is used, the next is the fallback */
  priority: z.number().int().min(0).max(100).default(10),
  active: z.boolean().default(true),
});
export type SaveProviderAccount = z.input<typeof saveProviderAccountSchema>;

export interface ProviderAccountDto {
  id: string;
  channel: IntegrationChannel;
  provider: string;
  providerLabel: string;
  displayName: string;
  mode: z.infer<typeof integrationModeSchema>;
  settings: Record<string, string>;
  /** Which secret fields hold a value; the values never leave the server */
  secretsSet: Record<string, boolean>;
  priority: number;
  active: boolean;
  /** For payment gateways: the address to paste into the gateway's webhook setting */
  webhookPath: string | null;
  updatedAt: string;
}

export interface IntegrationsDto {
  providers: ProviderInfo[];
  accounts: ProviderAccountDto[];
}

export const testSmsSchema = z.object({ to: z.string().trim().min(7).max(20) });
export type TestSms = z.infer<typeof testSmsSchema>;

export interface TestResult {
  ok: boolean;
  message: string;
  providerRef?: string | null;
  checkoutUrl?: string | null;
}

// Payments ------------------------------------------------------------------

export const paymentPurposeSchema = z.enum(['ORDER', 'ORDER_DEPOSIT', 'INVOICE', 'DELIVERY_COD', 'TEST']);
export const paymentStatusSchema = z.enum([
  'CREATED',
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
  'PARTLY_REFUNDED',
  'REFUNDED',
]);
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

export const createPaymentIntentSchema = z.object({
  purpose: paymentPurposeSchema,
  /** The order or invoice reference, until those tables exist */
  sourceRef: z.string().trim().min(1).max(80),
  amountKobo: z
    .string()
    .regex(/^\d+$/)
    .refine((v) => BigInt(v) > 0n, 'Enter an amount above zero'),
  customerEmail: z.string().trim().email().max(160),
  customerPhone: z.string().trim().max(20).optional(),
  customerName: z.string().trim().max(120).optional(),
  /** Where the gateway sends the shopper back */
  returnUrl: z.string().url().max(500),
  /** A particular gateway; otherwise the first active one */
  providerAccountId: z.string().uuid().optional(),
});
export type CreatePaymentIntent = z.input<typeof createPaymentIntentSchema>;

export interface PaymentIntentDto {
  id: string;
  purpose: z.infer<typeof paymentPurposeSchema>;
  sourceRef: string;
  amountKobo: string;
  currency: string;
  status: PaymentStatus;
  provider: string;
  providerAccountId: string;
  providerRef: string | null;
  checkoutUrl: string | null;
  succeededAt: string | null;
  createdAt: string;
}
