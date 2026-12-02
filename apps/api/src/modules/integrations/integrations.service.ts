import { Inject, Injectable } from '@nestjs/common';
import type {
  IntegrationChannel,
  IntegrationsDto,
  ProviderAccountDto,
  ProviderInfo,
  SaveProviderAccount,
  TestResult,
} from '@pharmaplex/contracts';
import { saveProviderAccountSchema } from '@pharmaplex/contracts';
import type { Prisma, TenantTx } from '@pharmaplex/db';
import { normalisePhone } from '@pharmaplex/domain';
import { RequestContext } from '@pharmaplex/platform';
import { APP_CONFIG, type AppConfig } from '../../config';
import { TenantDb } from '../../platform/db/tenant-db';
import { AppError } from '../../platform/http/app-error';
import { NotifyService } from './notify.service';
import { PAYMENT_ADAPTERS, paymentAdapter } from './payments/payment-adapters';
import { SecretBox } from './secret-box';
import { SMS_ADAPTERS, smsAdapter } from './sms/sms-adapters';

type AccountRow = {
  id: string;
  provider: string;
  displayName: string;
  mode: 'TEST' | 'LIVE';
  settings: Prisma.JsonValue;
  secretCiphertext: string | null;
  priority: number;
  active: boolean;
  updatedAt: Date;
};

export const infoOf = (channel: IntegrationChannel, provider: string): ProviderInfo | undefined =>
  (channel === 'SMS' ? smsAdapter(provider) : paymentAdapter(provider))?.info;

/**
 * Settings → Integrations (ADR 0014): the owner connects SMS and payment
 * gateways. Each gateway is an adapter that lists its own fields; secrets are
 * encrypted before they are stored and never sent back.
 */
@Injectable()
export class IntegrationsService {
  readonly box: SecretBox;

  constructor(
    private readonly db: TenantDb,
    private readonly notify: NotifyService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.box = new SecretBox(config.integrationsKey, config.jwtSecret);
  }

  list(): Promise<IntegrationsDto> {
    const { tenantId } = RequestContext.requireTenant();
    return this.db.read(async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
      const [sms, pay] = await Promise.all([
        tx.notifyProviderAccount.findMany({
          where: { channel: 'SMS' },
          orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
        }),
        tx.paymentProviderAccount.findMany({ orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }] }),
      ]);
      return {
        providers: [...SMS_ADAPTERS, ...PAYMENT_ADAPTERS].map((a) => a.info),
        accounts: [
          ...sms.map((a) => this.dto('SMS', a, tenant.slug)),
          ...pay.map((a) => this.dto('PAYMENT', a, tenant.slug)),
        ],
      };
    });
  }

  save(id: string | null, raw: SaveProviderAccount): Promise<ProviderAccountDto> {
    const input = saveProviderAccountSchema.parse(raw);
    const info = infoOf(input.channel, input.provider);
    if (!info) throw AppError.badRequest('Unknown provider');
    const { tenantId } = RequestContext.requireTenant();
    return this.db.run(async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
      const existing = id ? await this.find(tx, input.channel, id) : null;
      if (id && !existing) throw AppError.notFound('Integration not found');
      if (existing && existing.provider !== input.provider)
        throw AppError.badRequest('The provider of a saved integration cannot change');

      // Only the adapter's own fields are kept, each on its side.
      const settings: Record<string, string> = {};
      const secrets = this.box.open(existing?.secretCiphertext ?? null);
      for (const f of info.fields) {
        if (f.secret) {
          if (f.key in input.secrets) secrets[f.key] = input.secrets[f.key]!.trim();
        } else if (input.settings[f.key] !== undefined && input.settings[f.key] !== '') {
          settings[f.key] = input.settings[f.key]!.trim();
        }
        const value = f.secret ? secrets[f.key] : settings[f.key];
        if (f.required && !value && input.active)
          throw AppError.badRequest(`${info.label}: enter the ${f.label.toLowerCase()}`);
        if (f.options && settings[f.key] && !f.options.includes(settings[f.key]!)) {
          throw AppError.badRequest(`${f.label}: choose one of ${f.options.join(', ')}`);
        }
      }
      const data = {
        provider: input.provider,
        displayName: input.displayName,
        mode: input.mode,
        settings,
        secretCiphertext: this.box.seal(secrets),
        priority: input.priority,
        active: input.active,
      };
      const row =
        input.channel === 'SMS'
          ? existing
            ? await tx.notifyProviderAccount.update({ where: { id: existing.id }, data })
            : await tx.notifyProviderAccount.create({ data: { ...data, tenantId, channel: 'SMS' } })
          : existing
            ? await tx.paymentProviderAccount.update({ where: { id: existing.id }, data })
            : await tx.paymentProviderAccount.create({ data: { ...data, tenantId } }).catch((e: unknown) => {
                if ((e as { code?: string }).code === 'P2002') {
                  throw AppError.conflict(
                    'INTEGRATION_EXISTS',
                    'There is already a gateway with this provider, mode and name',
                  );
                }
                throw e;
              });
      return this.dto(input.channel, row, tenant.slug);
    });
  }

  /** Switched off, and its keys wiped. History (messages, payments) keeps pointing at it. */
  remove(channel: IntegrationChannel, id: string): Promise<void> {
    return this.db.run(async (tx) => {
      if (!(await this.find(tx, channel, id))) throw AppError.notFound('Integration not found');
      const data = { active: false, secretCiphertext: null };
      if (channel === 'SMS') await tx.notifyProviderAccount.update({ where: { id }, data });
      else await tx.paymentProviderAccount.update({ where: { id }, data });
    });
  }

  async testSms(id: string, to: string): Promise<TestResult> {
    const phone = normalisePhone(to);
    if (!phone) throw AppError.badRequest('That is not a phone number we can use');
    const { tenantId } = RequestContext.requireTenant();
    const tenant = await this.db.read((tx) => tx.tenant.findUniqueOrThrow({ where: { id: tenantId } }));
    const r = await this.notify.sendSms(tenantId, phone, `Test message from ${tenant.name} on PharmaPlex.`, {
      templateKey: 'integration.test',
      accountId: id,
    });
    return r.sent
      ? { ok: true, message: `Sent to ${phone} through ${r.provider}`, providerRef: r.providerRef }
      : { ok: false, message: r.error };
  }

  messages() {
    return this.db.read((tx) =>
      tx.notifyMessage.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          templateKey: true,
          toAddress: true,
          bodyRendered: true,
          status: true,
          provider: true,
          error: true,
          createdAt: true,
        },
      }),
    );
  }

  private find(tx: TenantTx, channel: IntegrationChannel, id: string): Promise<AccountRow | null> {
    return channel === 'SMS'
      ? tx.notifyProviderAccount.findUnique({ where: { id } })
      : tx.paymentProviderAccount.findUnique({ where: { id } });
  }

  private dto(channel: IntegrationChannel, a: AccountRow, tenantSlug: string): ProviderAccountDto {
    const info = infoOf(channel, a.provider);
    let secrets: Record<string, string> = {};
    try {
      secrets = this.box.open(a.secretCiphertext);
    } catch {
      // The key changed: the owner enters the secrets again.
    }
    return {
      id: a.id,
      channel,
      provider: a.provider,
      providerLabel: info?.label ?? a.provider,
      displayName: a.displayName,
      mode: a.mode,
      settings: (a.settings ?? {}) as Record<string, string>,
      secretsSet: Object.fromEntries(
        (info?.fields ?? []).filter((f) => f.secret).map((f) => [f.key, !!secrets[f.key]]),
      ),
      priority: a.priority,
      active: a.active,
      webhookPath: channel === 'PAYMENT' && info?.webhooks ? `/api/v1/payments/webhooks/${tenantSlug}/${a.id}` : null,
      updatedAt: a.updatedAt.toISOString(),
    };
  }
}
