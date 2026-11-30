import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { applyTenantContext, pgAdapter, PrismaClient, type TenantTx } from '@pharmaplex/db';
import { APP_CONFIG, AppConfig } from '../config';

export type { TenantTx } from '@pharmaplex/db';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super({ adapter: pgAdapter(config.databaseUrl) });
  }

  /**
   * Run work for one tenant. Inside the transaction the connection drops to the
   * pharmaplex_app role and sets app.tenant_id, so PostgreSQL row-level
   * security only shows and accepts that tenant's rows. All access to tenant
   * tables must go through here (or TenantDb, for new code).
   */
  async withTenant<T>(tenantId: string, work: (tx: TenantTx) => Promise<T>, opts?: { timeout?: number }): Promise<T> {
    return this.$transaction(async (tx) => {
      await applyTenantContext(tx, { tenantId });
      return work(tx);
    }, opts?.timeout ? { timeout: opts.timeout, maxWait: 10_000 } : undefined);
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
