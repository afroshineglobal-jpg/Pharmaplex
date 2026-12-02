import { Inject, Injectable, Logger } from '@nestjs/common';
import type { CreatePaymentIntent, PaymentIntentDto, PaymentStatus } from '@pharmaplex/contracts';
import { createPaymentIntentSchema } from '@pharmaplex/contracts';
import type { Prisma, TenantTx } from '@pharmaplex/db';
import { uuidv7 } from '@pharmaplex/platform';
import { APP_CONFIG, type AppConfig } from '../../config';
import { AppError } from '../../platform/http/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { ProviderHttp } from './http';
import type { PaymentConfig, Verified } from './payments/payment-adapter';
import { paymentAdapter } from './payments/payment-adapters';
import { SecretBox } from './secret-box';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN: PaymentStatus[] = ['CREATED', 'PENDING'];

type Intent = Prisma.PaymentIntentGetPayload<{ include: { providerAccount: true } }>;

/**
 * Online payments through the tenant's gateways (ADR 0014). An intent is
 * created first, so its id is the reference the gateway sees. A payment only
 * becomes SUCCEEDED after the gateway itself confirms it (verify), with the
 * same amount and currency; a webhook only triggers that check.
 *
 * Methods take the tenant explicitly: the shop (P6) and gateway webhooks call
 * them without a signed-in staff member.
 */
@Injectable()
export class PaymentsService {
  private readonly log = new Logger('Payments');
  private readonly box: SecretBox;
  private readonly listeners: ((tenantId: string, intent: PaymentIntentDto) => Promise<void>)[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly http: ProviderHttp,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.box = new SecretBox(config.integrationsKey, config.jwtSecret);
  }

  /**
   * Called once, after a payment turns SUCCEEDED (gateway confirmation or
   * marked received). Ordering registers here to confirm the order.
   */
  onSucceeded(listener: (tenantId: string, intent: PaymentIntentDto) => Promise<void>) {
    this.listeners.push(listener);
  }

  private async succeeded(tenantId: string, intent: PaymentIntentDto) {
    for (const l of this.listeners) {
      try {
        await l(tenantId, intent);
      } catch (e) {
        this.log.error(`After payment ${intent.id}: ${e instanceof Error ? e.message : e}`);
      }
    }
  }

  async create(tenantId: string, raw: CreatePaymentIntent): Promise<PaymentIntentDto> {
    const input = createPaymentIntentSchema.parse(raw);
    const { intent, account, currency } = await this.prisma.withTenant(tenantId, async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
      const account = await tx.paymentProviderAccount.findFirst({
        where: { active: true, ...(input.providerAccountId ? { id: input.providerAccountId } : {}) },
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      });
      if (!account) throw AppError.badRequest('No payment gateway is set up. Add one in Settings → Integrations');
      const intent = await tx.paymentIntent.create({
        data: {
          id: uuidv7(),
          tenantId,
          purpose: input.purpose,
          sourceRef: input.sourceRef,
          customerEmail: input.customerEmail,
          customerPhone: input.customerPhone ?? null,
          amountKobo: BigInt(input.amountKobo),
          currency: tenant.currency,
          providerAccountId: account.id,
          returnUrl: input.returnUrl,
          expiresAt: new Date(Date.now() + 24 * 3600_000),
        },
      });
      return { intent, account, currency: tenant.currency };
    });

    const adapter = paymentAdapter(account.provider);
    if (!adapter) throw AppError.badRequest('This gateway is no longer supported');
    let created;
    try {
      created = await adapter.create(this.http, this.config(account), {
        reference: intent.id,
        amountMinor: intent.amountKobo,
        currency,
        email: input.customerEmail,
        phone: input.customerPhone,
        name: input.customerName,
        description: `${input.purpose === 'TEST' ? 'Test payment' : 'Payment'} ${input.sourceRef}`,
        returnUrl: input.returnUrl,
      });
    } catch (e) {
      created = { ok: false as const, error: e instanceof Error ? e.message : 'Could not reach the gateway' };
    }
    return this.prisma.withTenant(tenantId, async (tx) => {
      if (!created.ok) {
        await tx.paymentIntent.update({ where: { id: intent.id }, data: { status: 'FAILED' } });
        this.log.warn(`Payment through ${account.provider} could not start: ${created.error}`);
        throw new AppError(
          'PAYMENT_PROVIDER_ERROR',
          502,
          `${adapter.info.label} did not accept the payment: ${created.error}`,
        );
      }
      const row = await tx.paymentIntent.update({
        where: { id: intent.id },
        data: { status: 'PENDING', checkoutUrl: created.checkoutUrl, providerRef: created.providerRef },
        include: { providerAccount: true },
      });
      return dto(row);
    });
  }

  get(tenantId: string, id: string): Promise<PaymentIntentDto> {
    return this.prisma.withTenant(tenantId, async (tx) => dto(await intentOrThrow(tx, id)));
  }

  list(tenantId: string, sourceRef?: string): Promise<PaymentIntentDto[]> {
    return this.prisma.withTenant(tenantId, async (tx) =>
      (
        await tx.paymentIntent.findMany({
          where: sourceRef ? { sourceRef } : {},
          orderBy: { createdAt: 'desc' },
          take: 100,
          include: { providerAccount: true },
        })
      ).map(dto),
    );
  }

  /** Asks the gateway what happened and records it. Safe to call any number of times. */
  async verify(tenantId: string, id: string): Promise<PaymentIntentDto> {
    const intent = await this.prisma.withTenant(tenantId, (tx) => intentOrThrow(tx, id));
    if (!OPEN.includes(intent.status)) return dto(intent);
    const adapter = paymentAdapter(intent.providerAccount.provider);
    if (!adapter) return dto(intent);
    let result: Verified;
    try {
      result = await adapter.verify(this.http, this.config(intent.providerAccount), {
        reference: intent.id,
        providerRef: intent.providerRef,
      });
    } catch (e) {
      result = { ok: false, error: e instanceof Error ? e.message : 'Could not reach the gateway' };
    }
    if (!result.ok) throw new AppError('PAYMENT_PROVIDER_ERROR', 502, `${adapter.info.label}: ${result.error}`);
    return this.apply(tenantId, intent, result);
  }

  /** Bank transfer or pay on delivery: the accountant records the money as received. */
  async markPaid(tenantId: string, id: string): Promise<PaymentIntentDto> {
    const paid = await this.prisma.withTenant(tenantId, async (tx) => {
      const intent = await intentOrThrow(tx, id);
      if (intent.providerAccount.provider !== 'MANUAL') {
        throw AppError.badRequest('Gateway payments are confirmed by the gateway; use Check payment');
      }
      if (!OPEN.includes(intent.status))
        throw AppError.conflict('PAYMENT_STATE', `This payment is ${intent.status.toLowerCase()}`);
      return dto(await setStatus(tx, intent, 'SUCCEEDED'));
    });
    await this.succeeded(tenantId, paid);
    return paid;
  }

  /**
   * A gateway's webhook. The signature is checked with that gateway's secret;
   * each event is stored once; the payment is then verified with the gateway.
   */
  async webhook(
    tenantSlug: string,
    accountId: string,
    raw: string,
    headers: Record<string, string | undefined>,
  ): Promise<{ status: number; outcome: string }> {
    const tenant = await this.prisma.tenant.findUnique({ where: { slug: tenantSlug } });
    if (!tenant || !UUID.test(accountId)) return { status: 404, outcome: 'unknown' };
    const account = await this.prisma.withTenant(tenant.id, (tx) =>
      tx.paymentProviderAccount.findUnique({ where: { id: accountId } }),
    );
    const adapter = account && paymentAdapter(account.provider);
    if (!account || !adapter) return { status: 404, outcome: 'unknown' };

    const event = adapter.webhook(this.config(account), raw, headers);
    let payload: Prisma.InputJsonValue;
    try {
      payload = JSON.parse(raw) as Prisma.InputJsonValue;
    } catch {
      payload = { raw: raw.slice(0, 2000) };
    }
    const receipt = await this.prisma.withTenant(tenant.id, async (tx) => {
      const eventId = event.valid ? event.eventId : `invalid:${uuidv7()}`;
      const dup = await tx.webhookReceipt.findUnique({
        where: {
          tenantId_providerAccountId_providerEventId: {
            tenantId: tenant.id,
            providerAccountId: account.id,
            providerEventId: eventId,
          },
        },
      });
      if (dup) return null;
      return tx.webhookReceipt.create({
        data: {
          tenantId: tenant.id,
          providerAccountId: account.id,
          providerEventId: eventId,
          signatureValid: event.valid,
          payload,
        },
      });
    });
    if (!receipt) return { status: 200, outcome: 'duplicate' };
    if (!event.valid) {
      await this.finish(tenant.id, receipt.id, null, 'BAD_SIGNATURE');
      return { status: 401, outcome: 'bad signature' };
    }

    const intent = await this.prisma.withTenant(tenant.id, (tx) =>
      tx.paymentIntent.findFirst({
        where: {
          providerAccountId: account.id,
          OR: [
            ...(event.reference && UUID.test(event.reference) ? [{ id: event.reference }] : []),
            ...(event.providerRef ? [{ providerRef: event.providerRef }] : []),
          ],
        },
      }),
    );
    if (!intent || !event.status) {
      await this.finish(tenant.id, receipt.id, intent?.id ?? null, intent ? 'IGNORED' : 'NO_PAYMENT');
      return { status: 200, outcome: intent ? 'ignored' : 'no matching payment' };
    }
    let outcome: string;
    try {
      outcome = (await this.verify(tenant.id, intent.id)).status;
    } catch (e) {
      outcome = e instanceof AppError && e.code === 'PAYMENT_AMOUNT_MISMATCH' ? 'AMOUNT_MISMATCH' : 'VERIFY_FAILED';
      this.log.warn(`Webhook for ${intent.id}: ${e instanceof Error ? e.message : e}`);
    }
    await this.finish(tenant.id, receipt.id, intent.id, outcome);
    // A failed check is answered 500 so the gateway sends the webhook again later.
    return outcome === 'VERIFY_FAILED' ? { status: 500, outcome } : { status: 200, outcome };
  }

  private async apply(tenantId: string, intent: Intent, v: Extract<Verified, { ok: true }>): Promise<PaymentIntentDto> {
    let changed = false;
    const result = await this.prisma.withTenant(tenantId, async (tx) => {
      const [locked] = await tx.$queryRaw<{ status: PaymentStatus }[]>`
        SELECT status FROM payment.payment_intents WHERE id = ${intent.id}::uuid FOR UPDATE`;
      const current = await intentOrThrow(tx, intent.id);
      if (!locked || !OPEN.includes(current.status) || v.status === 'PENDING') return dto(current);
      if (v.status === 'SUCCEEDED') {
        const amountOk = v.amountMinor == null || v.amountMinor === current.amountKobo;
        const currencyOk = !v.currency || v.currency.toUpperCase() === current.currency;
        if (!amountOk || !currencyOk) {
          this.log.error(
            `Payment ${current.id}: gateway says ${v.amountMinor} ${v.currency}, expected ${current.amountKobo} ${current.currency}`,
          );
          throw AppError.conflict(
            'PAYMENT_AMOUNT_MISMATCH',
            'The gateway reports a different amount; check it with the gateway',
          );
        }
      }
      changed = true;
      return dto(await setStatus(tx, current, v.status));
    });
    if (changed && result.status === 'SUCCEEDED') await this.succeeded(tenantId, result);
    return result;
  }

  private finish(tenantId: string, receiptId: string, intentId: string | null, outcome: string) {
    return this.prisma.withTenant(tenantId, (tx) =>
      tx.webhookReceipt.update({
        where: { id: receiptId },
        data: { paymentIntentId: intentId, outcome, processedAt: new Date() },
      }),
    );
  }

  private config(a: {
    mode: 'TEST' | 'LIVE';
    settings: Prisma.JsonValue;
    secretCiphertext: string | null;
  }): PaymentConfig {
    return {
      mode: a.mode,
      settings: (a.settings ?? {}) as Record<string, string>,
      secrets: this.box.open(a.secretCiphertext),
    };
  }
}

async function intentOrThrow(tx: TenantTx, id: string): Promise<Intent> {
  const row = UUID.test(id)
    ? await tx.paymentIntent.findUnique({ where: { id }, include: { providerAccount: true } })
    : null;
  if (!row) throw AppError.notFound('Payment not found');
  return row;
}

function setStatus(tx: TenantTx, intent: Intent, status: 'SUCCEEDED' | 'FAILED') {
  return tx.paymentIntent.update({
    where: { id: intent.id },
    data: { status, succeededAt: status === 'SUCCEEDED' ? new Date() : null, version: { increment: 1 } },
    include: { providerAccount: true },
  });
}

const dto = (r: Intent): PaymentIntentDto => ({
  id: r.id,
  purpose: r.purpose as PaymentIntentDto['purpose'],
  sourceRef: r.sourceRef,
  amountKobo: r.amountKobo.toString(),
  currency: r.currency,
  status: r.status,
  provider: r.providerAccount.provider,
  providerAccountId: r.providerAccountId,
  providerRef: r.providerRef,
  checkoutUrl: r.checkoutUrl,
  succeededAt: r.succeededAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
});
