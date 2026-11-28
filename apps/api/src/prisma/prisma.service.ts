import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../generated/prisma/client';
import { APP_CONFIG, AppConfig } from '../config';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TenantTx = Prisma.TransactionClient;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) });
  }

  /**
   * Run work for one tenant. Inside the transaction the connection drops to the
   * pharmaplex_app role and sets app.tenant_id, so PostgreSQL row-level
   * security only shows and accepts that tenant's rows. All access to tenant
   * tables must go through here.
   */
  async withTenant<T>(tenantId: string, work: (tx: TenantTx) => Promise<T>, opts?: { timeout?: number }): Promise<T> {
    if (!UUID_RE.test(tenantId)) throw new Error('Invalid tenant id');
    return this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE pharmaplex_app');
      await tx.$queryRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
      return work(tx);
    }, opts?.timeout ? { timeout: opts.timeout, maxWait: 10_000 } : undefined);
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
