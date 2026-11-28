import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateSaleRequest, PaymentMethod, SaleDto, SaleSummaryDto, SalesReportDto } from '@pharmaplex/contracts';
import { formatNaira, InsufficientStockError, LooseUnitsNotAllowedError, pickFefo, priceLine } from '@pharmaplex/domain';
import type { AuthContext } from '../auth/auth.types';
import { EventsService } from '../events/events.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService, TenantTx } from '../prisma/prisma.service';
import { addDays, lagosToday, toIsoDate } from '../stock/lagos-date';
import { applyMovement } from '../stock/ledger';

const saleInclude = {
  location: true,
  cashier: true,
  lines: { include: { product: true, batch: true } },
  payments: true,
} satisfies Prisma.SaleInclude;
type SaleWithAll = Prisma.SaleGetPayload<{ include: typeof saleInclude }>;

/** Receipt prefix from the location name: "Ikeja Branch" -> IKE */
export const receiptPrefix = (locationName: string) =>
  locationName.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase().padEnd(3, 'X');

/** Start of a Lagos calendar day as an instant. */
const lagosMidnight = (isoDate: string) => new Date(`${isoDate}T00:00:00+01:00`);

function isDuplicateKey(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return true;
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === '23505' || e?.cause?.code === '23505';
}

function toDto(s: SaleWithAll): SaleDto {
  return {
    id: s.id, number: s.number, shiftId: s.shiftId, madeOffline: s.madeOffline, source: s.source, locationId: s.locationId, locationName: s.location.name,
    cashierName: s.cashier.fullName, soldAt: s.soldAt.toISOString(), itemCount: s.lines.length,
    totalKobo: s.totalKobo.toString(), methods: [...new Set(s.payments.map((p) => p.method))],
    subtotalKobo: s.subtotalKobo.toString(), vatKobo: s.vatKobo.toString(), changeKobo: s.changeKobo.toString(),
    lines: s.lines.map((l) => ({
      productId: l.productId, productName: l.product.name, unitName: l.product.unitName, packSize: l.product.packSize,
      batchId: l.batchId, batchNumber: l.batch?.batchNumber ?? null, expiryDate: l.batch ? toIsoDate(l.batch.expiryDate) : null,
      quantity: l.quantity, amountKobo: l.amountKobo.toString(), vatKobo: l.vatKobo.toString(),
    })),
    payments: s.payments.map((p) => ({ method: p.method, amountKobo: p.amountKobo.toString(), reference: p.reference })),
  };
}

@Injectable()
export class SalesService {
  constructor(private readonly prisma: PrismaService, private readonly events: EventsService) {}

  private async nextNumber(tx: TenantTx, tenantId: string, prefix: string): Promise<string> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId + ':sale:' + prefix}))`;
    const [row] = await tx.$queryRaw<{ n: number }[]>`
      SELECT COALESCE(MAX(substring(number from 5)::int), 0) + 1 AS n FROM sales WHERE number LIKE ${prefix + '-%'}`;
    return `${prefix}-${String(row!.n).padStart(6, '0')}`;
  }

  /**
   * Record a till sale: price each line, take the units from the location's
   * unexpired batches earliest expiry first, write SALE movements to the
   * ledger and store the payments, all in one transaction. The same sale id
   * sent again returns the stored sale instead of selling twice.
   */
  async create(auth: AuthContext, input: CreateSaleRequest): Promise<SaleDto> {
    if (auth.role !== 'OWNER' && auth.locationId !== input.locationId) {
      throw new ForbiddenException('You can only sell at your own location');
    }
    const today = lagosToday();
    let result;
    try {
      result = await this.saveSale(auth, input, today);
    } catch (err) {
      // The same sale sent twice at once (a till retrying while the first try is still running):
      // the second insert loses the race on the id, so answer with the sale the first one stored.
      if (isDuplicateKey(err)) {
        const stored = await this.prisma.withTenant(auth.tenantId, (tx) => tx.sale.findUnique({ where: { id: input.id }, include: saleInclude }));
        if (stored) return toDto(stored);
      }
      throw err;
    }
    if (result.created) this.events.publish(auth.tenantId, { type: 'sale.created', locationId: input.locationId });
    return toDto(result.sale);
  }

  private saveSale(auth: AuthContext, input: CreateSaleRequest, today: string) {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const existing = await tx.sale.findUnique({ where: { id: input.id }, include: saleInclude });
      if (existing) return { sale: existing, created: false };

      const location = await tx.location.findUnique({ where: { id: input.locationId } });
      if (!location) throw new NotFoundException('Location not found');
      const products = await tx.product.findMany({ where: { id: { in: input.lines.map((l) => l.productId) }, active: true } });
      if (products.length !== input.lines.length) throw new BadRequestException('One of the products was not found');
      const byId = new Map(products.map((p) => [p.id, p]));

      // Price every line first, so a bad line fails before any stock moves.
      const priced = input.lines.map((l) => {
        const p = byId.get(l.productId)!;
        try {
          return { line: l, product: p, price: priceLine({ quantity: l.quantity, ...p }) };
        } catch (err) {
          if (err instanceof LooseUnitsNotAllowedError) throw new BadRequestException(`${p.name}: ${err.message}`);
          throw err;
        }
      });
      const subtotal = priced.reduce((t, x) => t + x.price.amountKobo, 0n);
      const vat = priced.reduce((t, x) => t + x.price.vatKobo, 0n);
      const total = subtotal + vat;
      const cost = priced.reduce((t, x) => t + x.price.costKobo, 0n);

      const paid = input.payments.reduce((t, p) => t + BigInt(p.amountKobo), 0n);
      if (paid < total) throw new BadRequestException(`Payments are short by ${formatNaira(total - paid)}`);
      const change = paid - total;
      const cash = input.payments.filter((p) => p.method === 'CASH').reduce((t, p) => t + BigInt(p.amountKobo), 0n);
      if (change > cash) throw new BadRequestException('Only cash can be overpaid and given back as change');

      // The sale belongs to the shift the till says it was in, if that is still this cashier's open shift
      // here; otherwise to the cashier's open shift at this branch, if there is one.
      const openHere = { cashierId: auth.userId, locationId: location.id, closedAt: null };
      const shift = (input.shiftId ? await tx.shift.findFirst({ where: { id: input.shiftId, ...openHere } }) : null)
        ?? await tx.shift.findFirst({ where: openHere });
      const sale = await tx.sale.create({
        data: {
          shiftId: shift?.id ?? null,
          id: input.id, tenantId: auth.tenantId, number: await this.nextNumber(tx, auth.tenantId, receiptPrefix(location.name)),
          locationId: location.id, cashierId: auth.userId, source: 'POS', subtotalKobo: subtotal, vatKobo: vat,
          totalKobo: total, costKobo: cost, changeKobo: change, soldAt: input.soldAt ? new Date(input.soldAt) : new Date(),
          madeOffline: input.offline ?? false,
        },
      });

      for (const { line, product, price } of priced) {
        const rows = await tx.$queryRaw<{ batch_id: string; batch_number: string; expiry_date: Date; quantity: number }[]>`
          SELECT l.batch_id, b.batch_number, b.expiry_date, l.quantity
          FROM stock_levels l JOIN batches b ON b.id = l.batch_id
          WHERE l.location_id = ${location.id}::uuid AND l.product_id = ${product.id}::uuid AND l.quantity > 0
          FOR UPDATE OF l`;
        let picks;
        try {
          picks = pickFefo(
            rows.map((r) => ({ batchId: r.batch_id, batchNumber: r.batch_number, expiryDate: toIsoDate(r.expiry_date), available: r.quantity })),
            line.quantity, today,
          );
        } catch (err) {
          if (err instanceof InsufficientStockError) {
            throw new ConflictException(err.available > 0
              ? `Only ${err.available} ${product.unitName}s of ${product.name} are in stock here`
              : `${product.name} is out of stock here`);
          }
          throw err;
        }
        // Split the line's money across the batches it came from, in proportion; the last batch takes the rounding.
        let amountLeft = price.amountKobo, vatLeft = price.vatKobo, costLeft = price.costKobo;
        for (const [i, pick] of picks.entries()) {
          const last = i === picks.length - 1;
          const share = (v: bigint) => (v * BigInt(pick.quantity)) / BigInt(line.quantity);
          const amount = last ? amountLeft : share(price.amountKobo);
          const lineVat = last ? vatLeft : share(price.vatKobo);
          const lineCost = last ? costLeft : share(price.costKobo);
          amountLeft -= amount; vatLeft -= lineVat; costLeft -= lineCost;
          await tx.saleLine.create({
            data: { tenantId: auth.tenantId, saleId: sale.id, productId: product.id, batchId: pick.batchId, quantity: pick.quantity, amountKobo: amount, vatKobo: lineVat, costKobo: lineCost },
          });
          await applyMovement(tx, {
            tenantId: auth.tenantId, productId: product.id, batchId: pick.batchId, locationId: location.id,
            kind: 'SALE', quantity: -pick.quantity, userId: auth.userId, reference: sale.id, note: `Sale ${sale.number}`,
          });
        }
      }
      await tx.salePayment.createMany({
        data: input.payments.map((p) => ({ tenantId: auth.tenantId, saleId: sale.id, method: p.method, amountKobo: BigInt(p.amountKobo), reference: p.reference || null })),
      });
      return { sale: await tx.sale.findUniqueOrThrow({ where: { id: sale.id }, include: saleInclude }), created: true };
    });
  }

  list(auth: AuthContext, f: { locationId?: string; date?: string }): Promise<SaleSummaryDto[]> {
    const date = f.date ?? lagosToday();
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const rows = await tx.sale.findMany({
        where: {
          soldAt: { gte: lagosMidnight(date), lt: lagosMidnight(addDays(date, 1)) },
          ...(f.locationId ? { locationId: f.locationId } : {}),
        },
        include: saleInclude,
        orderBy: { soldAt: 'desc' },
        take: 300,
      });
      return rows.map((s) => {
        const { subtotalKobo: _s, vatKobo: _v, changeKobo: _c, lines: _l, payments: _p, ...summary } = toDto(s);
        return summary;
      });
    });
  }

  get(auth: AuthContext, id: string): Promise<SaleDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const s = await tx.sale.findUnique({ where: { id }, include: saleInclude });
      if (!s) throw new NotFoundException('Sale not found');
      return toDto(s);
    });
  }

  /** Sales for the last `days` days up to today (Lagos), with the same span before for comparison. */
  report(auth: AuthContext, days: number, locationId?: string): Promise<SalesReportDto> {
    const to = lagosToday();
    const from = addDays(to, -(days - 1));
    const prevFrom = addDays(from, -days);
    const start = lagosMidnight(from), end = lagosMidnight(addDays(to, 1)), prevStart = lagosMidnight(prevFrom);
    const loc = locationId ? Prisma.sql`AND s.location_id = ${locationId}::uuid` : Prisma.empty;
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const locations = await tx.location.findMany({ where: { kind: 'BRANCH', ...(locationId ? { id: locationId } : {}) }, orderBy: { name: 'asc' } });
      const daily = await tx.$queryRaw<{ d: Date; location_id: string; v: bigint; n: bigint }[]>`
        SELECT (s.sold_at AT TIME ZONE 'Africa/Lagos')::date AS d, s.location_id, SUM(s.total_kobo)::bigint AS v, COUNT(*) AS n
        FROM sales s WHERE s.sold_at >= ${start} AND s.sold_at < ${end} ${loc}
        GROUP BY 1, 2`;
      const [prev] = await tx.$queryRaw<{ v: bigint | null; n: bigint }[]>`
        SELECT SUM(s.total_kobo)::bigint AS v, COUNT(*) AS n FROM sales s WHERE s.sold_at >= ${prevStart} AND s.sold_at < ${start} ${loc}`;
      const byLocation = await tx.$queryRaw<{ location_id: string; v: bigint; c: bigint; n: bigint }[]>`
        SELECT s.location_id, SUM(s.total_kobo)::bigint AS v, SUM(s.cost_kobo)::bigint AS c, COUNT(*) AS n
        FROM sales s WHERE s.sold_at >= ${start} AND s.sold_at < ${end} ${loc} GROUP BY 1`;
      const top = await tx.$queryRaw<{ product_id: string; name: string; unit_name: string; pack_size: number; v: bigint; q: bigint }[]>`
        SELECT p.id AS product_id, p.name, p.unit_name, p.pack_size, SUM(l.amount_kobo + l.vat_kobo)::bigint AS v, SUM(l.quantity)::bigint AS q
        FROM sale_lines l JOIN sales s ON s.id = l.sale_id JOIN products p ON p.id = l.product_id
        WHERE s.sold_at >= ${start} AND s.sold_at < ${end} ${loc}
        GROUP BY p.id ORDER BY v DESC LIMIT 8`;
      // Change handed back comes out of the cash taken.
      const mix = await tx.$queryRaw<{ method: PaymentMethod; v: bigint }[]>`
        SELECT x.method, SUM(x.v)::bigint AS v FROM (
          SELECT p.method, p.amount_kobo - CASE WHEN p.method = 'CASH' THEN s.change_kobo ELSE 0 END AS v
          FROM sale_payments p JOIN sales s ON s.id = p.sale_id
          WHERE s.sold_at >= ${start} AND s.sold_at < ${end} ${loc}
        ) x GROUP BY 1`;

      const dayList: SalesReportDto['days'] = [];
      for (let d = from; d <= to; d = addDays(d, 1)) dayList.push({ date: d, salesKobo: {}, count: 0 });
      const dayIndex = new Map(dayList.map((d) => [d.date, d]));
      for (const r of daily) {
        const day = dayIndex.get(toIsoDate(r.d));
        if (!day) continue;
        day.salesKobo[r.location_id] = r.v.toString();
        day.count += Number(r.n);
      }
      const totalSales = byLocation.reduce((t, r) => t + r.v, 0n);
      const totalCost = byLocation.reduce((t, r) => t + r.c, 0n);
      const count = byLocation.reduce((t, r) => t + Number(r.n), 0);
      const locName = new Map(locations.map((l) => [l.id, l.name]));
      return {
        from, to,
        locations: locations.map((l) => ({ id: l.id, name: l.name })),
        days: dayList,
        totals: { salesKobo: totalSales.toString(), costKobo: totalCost.toString(), count, averageBasketKobo: count ? (totalSales / BigInt(count)).toString() : '0' },
        previous: { salesKobo: (prev?.v ?? 0n).toString(), count: Number(prev?.n ?? 0) },
        topProducts: top.map((t) => ({ productId: t.product_id, name: t.name, salesKobo: t.v.toString(), quantity: Number(t.q), unitName: t.unit_name, packSize: t.pack_size })),
        paymentMix: (['CASH', 'TRANSFER', 'CARD'] as const).map((m) => ({ method: m, amountKobo: (mix.find((x) => x.method === m)?.v ?? 0n).toString() })),
        byLocation: byLocation
          .map((r) => ({ locationId: r.location_id, name: locName.get(r.location_id) ?? 'Other', salesKobo: r.v.toString(), costKobo: r.c.toString(), count: Number(r.n) }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
  }
}
