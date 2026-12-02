import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config';
import { PrismaService } from '../../prisma/prisma.service';
import { ProviderHttp } from './http';
import { SecretBox } from './secret-box';
import { smsAdapter } from './sms/sms-adapters';

export type SendResult =
  | { sent: true; provider: string; providerRef: string | null; messageId: string }
  | { sent: false; error: string; noProvider: boolean };

/**
 * Sends SMS through the tenant's gateways in priority order: when one fails,
 * the next active one is tried. Every attempt is logged in notify.messages;
 * one-time codes are logged masked. Works without a signed-in user (sign-in
 * codes), so it opens its own tenant transaction.
 */
@Injectable()
export class NotifyService {
  private readonly log = new Logger('Notify');
  private readonly box: SecretBox;

  constructor(
    private readonly prisma: PrismaService,
    private readonly http: ProviderHttp,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.box = new SecretBox(config.integrationsKey, config.jwtSecret);
  }

  /** Whether the tenant has a gateway that really sends (not the test log). */
  async canSendSms(tenantId: string): Promise<boolean> {
    const n = await this.prisma.withTenant(tenantId, (tx) =>
      tx.notifyProviderAccount.count({ where: { channel: 'SMS', active: true, provider: { not: 'LOG' } } }),
    );
    return n > 0;
  }

  async sendSms(
    tenantId: string,
    to: string,
    body: string,
    opts: { templateKey: string; masked?: string; accountId?: string },
  ): Promise<SendResult> {
    const accounts = await this.prisma.withTenant(tenantId, (tx) =>
      tx.notifyProviderAccount.findMany({
        where: { channel: 'SMS', ...(opts.accountId ? { id: opts.accountId } : { active: true }) },
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      }),
    );
    const logged = opts.masked ?? body;
    if (accounts.length === 0) {
      await this.record(tenantId, { ...opts, to, body: logged, status: 'FAILED', error: 'No SMS gateway is set up' });
      return { sent: false, error: 'No SMS gateway is set up', noProvider: true };
    }
    const errors: string[] = [];
    for (const a of accounts) {
      const adapter = smsAdapter(a.provider);
      if (!adapter) continue;
      let result;
      try {
        result = await adapter.send(
          this.http,
          { mode: a.mode, settings: a.settings as Record<string, string>, secrets: this.box.open(a.secretCiphertext) },
          { to, body },
        );
      } catch (e) {
        result = { ok: false as const, error: e instanceof Error ? e.message : 'Could not reach the gateway' };
      }
      if (result.ok) {
        const id = await this.record(tenantId, {
          ...opts,
          to,
          body: logged,
          status: 'SENT',
          provider: a.provider,
          accountId: a.id,
          providerRef: result.providerRef,
        });
        return { sent: true, provider: adapter.info.label, providerRef: result.providerRef, messageId: id };
      }
      this.log.warn(`SMS through ${a.provider} failed: ${result.error}`);
      errors.push(`${adapter.info.label}: ${result.error}`);
      await this.record(tenantId, {
        ...opts,
        to,
        body: logged,
        status: 'FAILED',
        provider: a.provider,
        accountId: a.id,
        error: result.error,
      });
    }
    return { sent: false, error: errors.join('; ') || 'No usable SMS gateway', noProvider: false };
  }

  private async record(
    tenantId: string,
    m: {
      templateKey: string;
      to: string;
      body: string;
      status: 'SENT' | 'FAILED';
      provider?: string;
      accountId?: string;
      providerRef?: string | null;
      error?: string;
    },
  ): Promise<string> {
    const row = await this.prisma.withTenant(tenantId, (tx) =>
      tx.notifyMessage.create({
        data: {
          tenantId,
          templateKey: m.templateKey,
          channel: 'SMS',
          toAddress: m.to,
          bodyRendered: m.body,
          status: m.status,
          provider: m.provider ?? null,
          providerAccountId: m.accountId ?? null,
          providerRef: m.providerRef ?? null,
          error: m.error?.slice(0, 500) ?? null,
          sentAt: m.status === 'SENT' ? new Date() : null,
        },
      }),
    );
    return row.id;
  }
}
