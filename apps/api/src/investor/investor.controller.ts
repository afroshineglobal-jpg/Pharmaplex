import { Controller, Get } from '@nestjs/common';
import type { InvestorOverviewDto } from '@pharmaplex/contracts';
import type { AuthContext } from '../auth/auth.types';
import { Auth, Roles } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { addDays, lagosToday, toIsoDate } from '../stock/lagos-date';

const WEEKS = 13;
const CATEGORY_SLOTS = 6;
const lagosMidnight = (isoDate: string) => new Date(`${isoDate}T00:00:00+01:00`);
const pct = (part: bigint, whole: bigint) => (whole > 0n ? Number((part * 10000n) / whole) / 100 : 0);
const growth = (now: bigint, before: bigint) => (before > 0n ? Number(((now - before) * 10000n) / before) / 100 : null);

/** The business at a glance for owners and investors: growth, margin, branches, product mix and stock health. */
@Controller('investor')
export class InvestorController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('overview')
  @Roles('OWNER', 'INVESTOR')
  overview(@Auth() auth: AuthContext): Promise<InvestorOverviewDto> {
    const today = lagosToday();
    const end = lagosMidnight(addDays(today, 1));
    const d30 = lagosMidnight(addDays(today, -29));
    const d60 = lagosMidnight(addDays(today, -59));
    const d90 = lagosMidnight(addDays(today, -89));
    const weeksFrom = addDays(today, -(WEEKS * 7 - 1));
    const soon = addDays(today, 90);

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: auth.tenantId } });
      const locations = await tx.location.findMany({ where: { kind: 'BRANCH' }, orderBy: { name: 'asc' } });
      const activeProducts = await tx.product.count({ where: { active: true } });

      // Per branch: last 30 days, the 30 before, and 90 days for margin.
      const perBranch = await tx.$queryRaw<{
        location_id: string; v30: bigint | null; n30: bigint; vprev: bigint | null; sub90: bigint | null; cost90: bigint | null; n90: bigint;
      }[]>`
        SELECT s.location_id,
          SUM(s.total_kobo) FILTER (WHERE s.sold_at >= ${d30})::bigint AS v30,
          COUNT(*) FILTER (WHERE s.sold_at >= ${d30}) AS n30,
          SUM(s.total_kobo) FILTER (WHERE s.sold_at >= ${d60} AND s.sold_at < ${d30})::bigint AS vprev,
          SUM(s.subtotal_kobo)::bigint AS sub90, SUM(s.cost_kobo)::bigint AS cost90, COUNT(*) AS n90
        FROM sales s WHERE s.sold_at >= ${d90} AND s.sold_at < ${end}
        GROUP BY 1`;
      const [offline] = await tx.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM sales WHERE made_offline`;

      const weekly = await tx.$queryRaw<{ d: Date; location_id: string; v: bigint }[]>`
        SELECT (s.sold_at AT TIME ZONE 'Africa/Lagos')::date AS d, s.location_id, SUM(s.total_kobo)::bigint AS v
        FROM sales s WHERE s.sold_at >= ${lagosMidnight(weeksFrom)} AND s.sold_at < ${end}
        GROUP BY 1, 2`;

      const categories = await tx.$queryRaw<{ category: string; v: bigint; sub: bigint; cost: bigint }[]>`
        SELECT p.category, SUM(l.amount_kobo + l.vat_kobo)::bigint AS v, SUM(l.amount_kobo)::bigint AS sub, SUM(l.cost_kobo)::bigint AS cost
        FROM sale_lines l JOIN sales s ON s.id = l.sale_id JOIN products p ON p.id = l.product_id
        WHERE s.sold_at >= ${d90} AND s.sold_at < ${end}
        GROUP BY 1 ORDER BY v DESC`;

      const stock = await tx.$queryRaw<{ location_id: string; cost: bigint; retail: bigint; at_risk: bigint; expired: bigint }[]>`
        SELECT l.location_id,
          SUM(l.quantity * p.pack_cost_kobo / p.pack_size)::bigint AS cost,
          SUM(l.quantity * p.pack_price_kobo / p.pack_size)::bigint AS retail,
          COALESCE(SUM(l.quantity * p.pack_cost_kobo / p.pack_size) FILTER (WHERE b.expiry_date > ${today}::date AND b.expiry_date <= ${soon}::date), 0)::bigint AS at_risk,
          COALESCE(SUM(l.quantity * p.pack_cost_kobo / p.pack_size) FILTER (WHERE b.expiry_date <= ${today}::date), 0)::bigint AS expired
        FROM stock_levels l JOIN products p ON p.id = l.product_id JOIN batches b ON b.id = l.batch_id
        WHERE l.quantity > 0
        GROUP BY 1`;

      // ---- Put it together ----
      const sum = (f: (r: (typeof perBranch)[number]) => bigint | null) => perBranch.reduce((t, r) => t + (f(r) ?? 0n), 0n);
      const v30 = sum((r) => r.v30), vprev = sum((r) => r.vprev), sub90 = sum((r) => r.sub90), cost90 = sum((r) => r.cost90);
      const n30 = perBranch.reduce((t, r) => t + Number(r.n30), 0);
      const n90 = perBranch.reduce((t, r) => t + Number(r.n90), 0);
      const stockCost = stock.reduce((t, r) => t + r.cost, 0n);

      const weeks: InvestorOverviewDto['weeks'] = [];
      for (let i = WEEKS - 1; i >= 0; i--) weeks.push({ end: addDays(today, -7 * i), salesKobo: {} });
      for (const r of weekly) {
        const ago = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${toIsoDate(r.d)}T00:00:00Z`)) / 86_400_000);
        const week = weeks[WEEKS - 1 - Math.floor(ago / 7)];
        if (!week) continue;
        week.salesKobo[r.location_id] = ((BigInt(week.salesKobo[r.location_id] ?? '0')) + r.v).toString();
      }

      const head = categories.slice(0, CATEGORY_SLOTS);
      const tail = categories.slice(CATEGORY_SLOTS);
      const cats = head.map((c) => ({ category: c.category, salesKobo: c.v.toString(), grossMarginPct: pct(c.sub - c.cost, c.sub) }));
      if (tail.length) {
        const v = tail.reduce((t, c) => t + c.v, 0n), s = tail.reduce((t, c) => t + c.sub, 0n), c = tail.reduce((t, x) => t + x.cost, 0n);
        cats.push({ category: 'Other', salesKobo: v.toString(), grossMarginPct: pct(s - c, s) });
      }

      // Cost of goods over the last 30 days, for how long the shelves last and how fast stock turns.
      const [cogs30] = await tx.$queryRaw<{ c: bigint | null }[]>`SELECT SUM(cost_kobo)::bigint AS c FROM sales WHERE sold_at >= ${d30} AND sold_at < ${end}`;
      const dailyCogs = (cogs30?.c ?? 0n) / 30n;

      return {
        asOf: new Date().toISOString(),
        tenantName: tenant.name,
        headline: {
          revenue30Kobo: v30.toString(), revenuePrev30Kobo: vprev.toString(), growthPct: growth(v30, vprev),
          annualRunRateKobo: (v30 * 12n).toString(), grossMarginPct: pct(sub90 - cost90, sub90),
          transactions30: n30, averageBasketKobo: n30 ? (v30 / BigInt(n30)).toString() : '0',
          branches: locations.length, activeProducts, customersServed90: n90, offlineSales: Number(offline?.n ?? 0),
        },
        locations: locations.map((l) => ({ id: l.id, name: l.name })),
        weeks,
        branches: locations.map((l) => {
          const r = perBranch.find((x) => x.location_id === l.id);
          const lv30 = r?.v30 ?? 0n, ln30 = Number(r?.n30 ?? 0);
          return {
            locationId: l.id, name: l.name, revenue30Kobo: lv30.toString(), growthPct: growth(lv30, r?.vprev ?? 0n),
            grossMarginPct: pct((r?.sub90 ?? 0n) - (r?.cost90 ?? 0n), r?.sub90 ?? 0n), transactions30: ln30,
            averageBasketKobo: ln30 ? (lv30 / BigInt(ln30)).toString() : '0',
            stockValueKobo: (stock.find((s) => s.location_id === l.id)?.cost ?? 0n).toString(),
          };
        }),
        categories: cats,
        stock: {
          valueAtCostKobo: stockCost.toString(),
          valueAtRetailKobo: stock.reduce((t, r) => t + r.retail, 0n).toString(),
          atRiskKobo: stock.reduce((t, r) => t + r.at_risk, 0n).toString(),
          expiredKobo: stock.reduce((t, r) => t + r.expired, 0n).toString(),
          coverDays: dailyCogs > 0n ? Number(stockCost / dailyCogs) : null,
          turnsPerYear: stockCost > 0n ? Math.round(Number(((cogs30?.c ?? 0n) * 12n * 10n) / stockCost)) / 10 : null,
        },
      };
    });
  }
}
