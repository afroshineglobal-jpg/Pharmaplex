import type { Prisma } from './generated/prisma/client';

/** A Prisma transaction client, as given to $transaction callbacks. */
export type TenantTx = Prisma.TransactionClient;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TenantContext {
  tenantId: string;
  userId?: string | null;
  locationId?: string | null;
}

/**
 * Makes the rest of the transaction run for one tenant (implementation
 * architecture, section 11): switches to the pharmaplex_app role, which
 * row-level security always applies to, and sets app.tenant_id, app.user_id
 * and app.location_id for this transaction only.
 *
 * Call it first inside every tenant transaction. With an unset tenant no
 * tenant rows are visible at all.
 */
export async function applyTenantContext(
  tx: TenantTx,
  ctx: TenantContext,
  opts: { readOnly?: boolean } = {},
): Promise<void> {
  if (!UUID_RE.test(ctx.tenantId)) throw new Error('Invalid tenant id');
  if (opts.readOnly) await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
  await tx.$executeRawUnsafe('SET LOCAL ROLE pharmaplex_app');
  await tx.$queryRaw`SELECT set_config('app.tenant_id', ${ctx.tenantId}, true),
                            set_config('app.user_id', ${ctx.userId ?? ''}, true),
                            set_config('app.location_id', ${ctx.locationId ?? ''}, true)`;
}
