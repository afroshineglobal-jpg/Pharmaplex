import { Controller, Get } from '@nestjs/common';
import type { DashboardSummary } from '@pharmaplex/contracts';
import type { AuthContext } from '../auth/auth.types';
import { Auth } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { addDays, lagosToday } from '../stock/lagos-date';

export const EXPIRING_SOON_DAYS = 90;

type Results<T extends readonly (() => Promise<unknown>)[]> = { -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> };

async function sequence<const T extends readonly (() => Promise<unknown>)[]>(steps: T): Promise<Results<T>> {
  const out: unknown[] = [];
  for (const step of steps) out.push(await step());
  return out as Results<T>;
}

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('summary')
  summary(@Auth() auth: AuthContext): Promise<DashboardSummary> {
    const soon = addDays(lagosToday(), EXPIRING_SOON_DAYS);
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      // One connection per transaction: run the queries one after another.
      const today = lagosToday();
      const [tenant, locations, productCount, userCount, value, expiring, low, onOrder, todaySales] = await sequence([
        () => tx.tenant.findUniqueOrThrow({ where: { id: auth.tenantId } }),
        () => tx.location.findMany({ orderBy: [{ kind: 'desc' }, { name: 'asc' }] }),
        () => tx.product.count({ where: { active: true } }),
        () => tx.user.count({ where: { active: true } }),
        () => tx.$queryRaw<{ v: string | null }[]>`
          SELECT ROUND(SUM(l.quantity::numeric * p.pack_cost_kobo / p.pack_size))::text AS v
          FROM stock_levels l JOIN products p ON p.id = l.product_id WHERE l.quantity > 0`,
        () => tx.$queryRaw<{ n: bigint }[]>`
          SELECT COUNT(*) AS n FROM stock_levels l JOIN batches b ON b.id = l.batch_id
          WHERE l.quantity > 0 AND b.expiry_date <= ${soon}::date`,
        // A product is low at a branch when what is on hand there is under its reorder level.
        () => tx.$queryRaw<{ n: bigint }[]>`
          SELECT COUNT(*) AS n FROM (
            SELECT p.id, loc.id AS loc
            FROM products p CROSS JOIN locations loc
            LEFT JOIN stock_levels l ON l.product_id = p.id AND l.location_id = loc.id
            WHERE p.active AND p.reorder_level > 0 AND loc.kind = 'BRANCH'
            GROUP BY p.id, loc.id, p.reorder_level
            HAVING COALESCE(SUM(l.quantity), 0) < p.reorder_level
          ) t`,
        () => tx.$queryRaw<{ n: bigint; v: string | null }[]>`
          SELECT COUNT(DISTINCT o.id) AS n,
                 SUM((ol.ordered_packs - ol.received_packs)::numeric * ol.pack_cost_kobo)::text AS v
          FROM purchase_orders o JOIN purchase_order_lines ol ON ol.purchase_order_id = o.id
          WHERE o.status IN ('SENT', 'PARTLY_RECEIVED')`,
        () => tx.$queryRaw<{ location_id: string; v: bigint; n: bigint }[]>`
          SELECT location_id, SUM(total_kobo)::bigint AS v, COUNT(*) AS n FROM sales
          WHERE sold_at >= ${new Date(`${today}T00:00:00+01:00`)} AND sold_at < ${new Date(`${addDays(today, 1)}T00:00:00+01:00`)}
          GROUP BY location_id`,
      ]);
      const salesAt = new Map(todaySales.map((r) => [r.location_id, r]));
      return {
        tenantName: tenant.name,
        locations: locations.map((l) => ({ id: l.id, name: l.name, kind: l.kind, city: l.city })),
        productCount,
        userCount,
        stockValueKobo: value[0]?.v ?? '0',
        expiringSoonCount: Number(expiring[0]?.n ?? 0),
        lowStockCount: Number(low[0]?.n ?? 0),
        openOrderCount: Number(onOrder[0]?.n ?? 0),
        onOrderValueKobo: onOrder[0]?.v ?? '0',
        todaySalesKobo: todaySales.reduce((t, r) => t + r.v, 0n).toString(),
        todaySalesCount: todaySales.reduce((t, r) => t + Number(r.n), 0),
        todayByLocation: locations
          .filter((l) => l.kind === 'BRANCH')
          .map((l) => ({ locationId: l.id, name: l.name, salesKobo: (salesAt.get(l.id)?.v ?? 0n).toString(), count: Number(salesAt.get(l.id)?.n ?? 0) })),
      };
    });
  }
}
