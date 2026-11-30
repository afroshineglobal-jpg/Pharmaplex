import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { PrismaService, type TenantTx } from '../../prisma/prisma.service';
import { RequestContext } from '../context/request-context';
import { UUID_RE } from '../ids';

interface ActiveTx {
  tx: TenantTx;
  tenantId: string;
  readOnly: boolean;
}

const active = new AsyncLocalStorage<ActiveTx>();

/**
 * The tenant transaction for new code (implementation architecture, section 11).
 *
 * `run()` opens one transaction for the current request's tenant: it switches
 * to the pharmaplex_app role and sets app.tenant_id, app.user_id and
 * app.location_id (local to the transaction), so row-level security applies.
 * Anything called inside reads the same transaction with `tx()`; a nested
 * `run()` joins it instead of opening another.
 */
@Injectable()
export class TenantDb {
  constructor(private readonly prisma: PrismaService) {}

  /** Runs `work` in a read-write transaction for the current tenant. */
  run<T>(work: (tx: TenantTx) => Promise<T>, opts?: { timeoutMs?: number }): Promise<T> {
    return this.open(false, work, opts);
  }

  /** Runs `work` in a read-only transaction for the current tenant (queries). */
  read<T>(work: (tx: TenantTx) => Promise<T>, opts?: { timeoutMs?: number }): Promise<T> {
    return this.open(true, work, opts);
  }

  /** The transaction opened by an enclosing run() or read(); throws outside one. */
  tx(): TenantTx {
    const current = active.getStore();
    if (!current) throw new Error('No tenant transaction: call this inside TenantDb.run() or a command handler');
    return current.tx;
  }

  /** True inside run() or read(). */
  get inTransaction(): boolean {
    return active.getStore() !== undefined;
  }

  private async open<T>(
    readOnly: boolean,
    work: (tx: TenantTx) => Promise<T>,
    opts?: { timeoutMs?: number },
  ): Promise<T> {
    const ctx = RequestContext.requireTenant();
    const current = active.getStore();
    if (current) {
      if (current.tenantId !== ctx.tenantId) throw new Error('A nested transaction cannot switch tenant');
      if (current.readOnly && !readOnly) throw new Error('Cannot write inside a read-only transaction');
      return work(current.tx);
    }
    if (!UUID_RE.test(ctx.tenantId)) throw new Error('Invalid tenant id');

    return this.prisma.$transaction(
      async (tx) => {
        if (readOnly) await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        await tx.$executeRawUnsafe('SET LOCAL ROLE pharmaplex_app');
        await tx.$queryRaw`SELECT set_config('app.tenant_id', ${ctx.tenantId}, true),
                                  set_config('app.user_id', ${ctx.userId}, true),
                                  set_config('app.location_id', ${ctx.locationId ?? ''}, true)`;
        return active.run({ tx, tenantId: ctx.tenantId, readOnly }, () => work(tx));
      },
      { timeout: opts?.timeoutMs ?? 15_000, maxWait: 10_000 },
    );
  }
}
