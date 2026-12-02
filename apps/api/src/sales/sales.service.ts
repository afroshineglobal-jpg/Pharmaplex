import { PAYMENT_METHODS } from '@pharmaplex/contracts';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateSaleRequest, PaymentMethod, SaleDto, SaleSummaryDto, SalesReportDto } from '@pharmaplex/contracts';
import {
  codeDiscountKobo, codeProblem, DiscountCodeError, formatAmount, InsufficientStockError, LooseUnitsNotAllowedError, pickFefo,
  pointsEarned, pointsToKobo, priceBasket, priceLine,
} from '@pharmaplex/domain';
import type { AuthContext } from '../auth/auth.types';
import { codeRule, codeUses, findOrCreateCustomer, limitProblem, loyaltyRules, pointsBalance } from '../customers/customers.lib';
import { EventsService } from '../events/events.service';
import { Prisma } from '@pharmaplex/db';
import { PrismaService, TenantTx } from '../prisma/prisma.service';
import { addDays, lagosToday, toIsoDate } from '../stock/lagos-date';
import { applyMovement } from '../stock/ledger';

const saleInclude = {
  location: true,
  cashier: true,
  customer: true,
  discount: { include: { code: true } },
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

function toDto(s: SaleWithAll, pointsBalanceNow: number | null = null): SaleDto {
  const sum = (f: (l: SaleWithAll['lines'][number]) => bigint) => s.lines.reduce((t, l) => t + f(l), 0n);
  return {
    id: s.id, number: s.number, shiftId: s.shiftId, madeOffline: s.madeOffline, source: s.source, locationId: s.locationId, locationName: s.location.name,
    cashierName: s.cashier.fullName, soldAt: s.soldAt.toISOString(), itemCount: s.lines.length,
    totalKobo: s.totalKobo.toString(), methods: [...new Set(s.payments.map((p) => p.method))],
    customer: s.customer ? { id: s.customer.id, phone: s.customer.phone, fullName: s.customer.fullName } : null,
    subtotalKobo: s.subtotalKobo.toString(), vatKobo: s.vatKobo.toString(), changeKobo: s.changeKobo.toString(),
    lines: s.lines.map((l) => ({
      productId: l.productId, productName: l.product.name, unitName: l.product.unitName, packSize: l.product.packSize,
      batchId: l.batchId, batchNumber: l.batch?.batchNumber ?? null, expiryDate: l.batch ? toIsoDate(l.batch.expiryDate) : null,
      quantity: l.quantity, amountKobo: l.amountKobo.toString(), vatKobo: l.vatKobo.toString(),
      discountKobo: l.discountKobo.toString(), prescriptionId: l.prescriptionId,
      prescriptionBypassed: l.prescriptionBypassed, bypassReason: l.bypassReason,
    })),
    payments: s.payments.map((p) => ({ method: p.method, amountKobo: p.amountKobo.toString(), reference: p.reference })),
    grossKobo: (sum((l) => l.amountKobo) + sum((l) => l.discountKobo)).toString(),
    discountCode: s.discount?.code.code ?? null,
    discountKobo: s.discountKobo.toString(),
    pointsRedeemed: s.pointsRedeemed,
    pointsKobo: s.pointsKobo.toString(),
    pointsEarned: s.pointsEarned,
    pointsBalance: s.customerId ? pointsBalanceNow : null,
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

  private async dto(tx: TenantTx, s: SaleWithAll): Promise<SaleDto> {
    return toDto(s, s.customerId ? await pointsBalance(tx, s.customerId) : null);
  }

  /**
   * Record a till sale: price each line, take off a discount code and any
   * points spent, check prescriptions, take the units from the location's
   * unexpired batches earliest expiry first, write SALE movements to the
   * ledger, store the payments and the customer's points, all in one
   * transaction. The same sale id sent again returns the stored sale instead
   * of selling twice.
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
        const stored = await this.prisma.withTenant(auth.tenantId, async (tx) => {
          const s = await tx.sale.findUnique({ where: { id: input.id }, include: saleInclude });
          return s ? this.dto(tx, s) : null;
        });
        if (stored) return stored;
      }
      throw err;
    }
    if (result.created) this.events.publish(auth.tenantId, { type: 'sale.created', locationId: input.locationId });
    return result.sale;
  }

  private saveSale(auth: AuthContext, input: CreateSaleRequest, today: string) {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const existing = await tx.sale.findUnique({ where: { id: input.id }, include: saleInclude });
      if (existing) return { sale: await this.dto(tx, existing), created: false };

      const location = await tx.location.findUnique({ where: { id: input.locationId } });
      if (!location) throw new NotFoundException('Location not found');
      const products = await tx.product.findMany({ where: { id: { in: input.lines.map((l) => l.productId) }, active: true } });
      if (products.length !== input.lines.length) throw new BadRequestException('One of the products was not found');
      const byId = new Map(products.map((p) => [p.id, p]));
      const soldAt = input.soldAt ? new Date(input.soldAt) : new Date();
      // Codes and prescriptions are judged on the day the sale happened, which for an offline sale may be before today.
      const saleDay = lagosToday(soldAt) > today ? today : lagosToday(soldAt);
      const rules = await loyaltyRules(tx);
      // The company's tax rate and tenders (Settings, ADR 0012).
      const company = await tx.tenant.findUniqueOrThrow({ where: { id: auth.tenantId } });
      const taxBps = company.taxRateBps;
      const enabled = new Set(
        (company.paymentMethods as { method: string; enabled: boolean }[]).filter((m) => m.enabled).map((m) => m.method),
      );
      // A sale made offline is kept even if a tender was switched off since: the money was taken.
      const switchedOff = input.payments.find((p) => !enabled.has(p.method));
      if (switchedOff && !input.offline) throw new BadRequestException(`${switchedOff.method} payments are switched off in Settings`);

      const customer = input.customer ? await findOrCreateCustomer(tx, auth.tenantId, input.customer, location.id) : null;
      if (customer && input.redeemPoints) {
        // One spend of points at a time per customer, across every till.
        await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customer.id}::uuid FOR UPDATE`;
      }

      // Price every line first, so a bad line fails before any stock moves.
      const priced = input.lines.map((l) => {
        const p = byId.get(l.productId)!;
        try {
          return { line: l, product: p, price: priceLine({ quantity: l.quantity, ...p, taxBps }) };
        } catch (err) {
          if (err instanceof LooseUnitsNotAllowedError) throw new BadRequestException(`${p.name}: ${err.message}`);
          throw err;
        }
      });

      await this.checkPrescriptions(tx, priced, customer?.id ?? null, saleDay);

      // Discount code
      let code: Awaited<ReturnType<typeof tx.discountCode.findUnique>> = null;
      let codeKobo = 0n;
      const eligible = priced.map((x) => !x.product.prescriptionOnly || rules.prescriptionItemsEligible);
      let codeApplies = priced.map(() => false);
      if (input.discountCode) {
        const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM discount_codes WHERE code = ${input.discountCode} FOR UPDATE`;
        code = locked ? await tx.discountCode.findUnique({ where: { id: locked.id } }) : null;
        if (!code || !code.active) throw new BadRequestException(`${input.discountCode} is not a code we know`);
        const rule = codeRule(code);
        const problem = codeProblem(rule, { date: saleDay, locationId: location.id })
          ?? limitProblem(code, await codeUses(tx, code.id, customer?.id ?? null), customer?.id ?? null);
        if (problem) throw new BadRequestException(problem);
        codeApplies = priced.map((x) => !rule.productIds.length || rule.productIds.includes(x.product.id));
        const base = priced.reduce((t, x, i) => t + (eligible[i] && codeApplies[i] ? x.price.amountKobo : 0n), 0n);
        try {
          codeKobo = codeDiscountKobo(rule, base);
        } catch (err) {
          if (err instanceof DiscountCodeError) throw new BadRequestException(err.message);
          throw err;
        }
      }

      // Points spent
      let pointsKobo = 0n;
      const redeem = input.redeemPoints ?? 0;
      if (redeem) {
        if (!customer) throw new BadRequestException('Points need the customer’s phone number');
        if (redeem < rules.minRedeemPoints) throw new BadRequestException(`At least ${rules.minRedeemPoints} points can be spent at a time`);
        const balance = await pointsBalance(tx, customer.id);
        if (redeem > balance) throw new ConflictException(`${customer.fullName} has only ${balance} points`);
        pointsKobo = pointsToKobo(redeem, rules);
      }

      let basket;
      try {
        basket = priceBasket(
          priced.map((x, i) => ({ amountKobo: x.price.amountKobo, vatExempt: x.product.vatExempt, eligible: eligible[i]!, codeApplies: codeApplies[i]! })),
          { codeKobo, pointsKobo, taxBps },
        );
      } catch (err) {
        if (err instanceof DiscountCodeError) throw new BadRequestException(err.message);
        throw err;
      }
      const total = basket.totalKobo;
      const cost = priced.reduce((t, x) => t + x.price.costKobo, 0n);

      const paid = input.payments.reduce((t, p) => t + BigInt(p.amountKobo), 0n);
      if (paid < total) throw new BadRequestException(`Payments are short by ${formatAmount(total - paid)}`);
      const change = paid - total;
      const cash = input.payments.filter((p) => p.method === 'CASH').reduce((t, p) => t + BigInt(p.amountKobo), 0n);
      if (change > cash) throw new BadRequestException('Only cash can be overpaid and given back as change');
      const earned = customer ? pointsEarned(basket.earnBaseKobo, rules) : 0;

      // The sale belongs to the shift the till says it was in, if that is still this cashier's open shift
      // here; otherwise to the cashier's open shift at this branch, if there is one.
      const openHere = { cashierId: auth.userId, locationId: location.id, closedAt: null };
      const shift = (input.shiftId ? await tx.shift.findFirst({ where: { id: input.shiftId, ...openHere } }) : null)
        ?? await tx.shift.findFirst({ where: openHere });
      const sale = await tx.sale.create({
        data: {
          shiftId: shift?.id ?? null,
          id: input.id, tenantId: auth.tenantId, number: await this.nextNumber(tx, auth.tenantId, receiptPrefix(location.name)),
          locationId: location.id, cashierId: auth.userId, source: 'POS', subtotalKobo: basket.subtotalKobo, vatKobo: basket.vatKobo,
          totalKobo: total, costKobo: cost, changeKobo: change, soldAt,
          madeOffline: input.offline ?? false,
          customerId: customer?.id ?? null, discountKobo: codeKobo, pointsKobo, pointsRedeemed: redeem, pointsEarned: earned,
        },
      });

      for (const [index, { line, product }] of priced.entries()) {
        const price = { ...basket.lines[index]!, costKobo: priced[index]!.price.costKobo };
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
        let amountLeft = price.amountKobo, vatLeft = price.vatKobo, costLeft = price.costKobo, discountLeft = price.discountKobo;
        for (const [i, pick] of picks.entries()) {
          const last = i === picks.length - 1;
          const share = (v: bigint) => (v * BigInt(pick.quantity)) / BigInt(line.quantity);
          const amount = last ? amountLeft : share(price.amountKobo);
          const lineVat = last ? vatLeft : share(price.vatKobo);
          const lineCost = last ? costLeft : share(price.costKobo);
          const lineDiscount = last ? discountLeft : share(price.discountKobo);
          amountLeft -= amount; vatLeft -= lineVat; costLeft -= lineCost; discountLeft -= lineDiscount;
          await tx.saleLine.create({
            data: {
              tenantId: auth.tenantId, saleId: sale.id, productId: product.id, batchId: pick.batchId, quantity: pick.quantity,
              amountKobo: amount, vatKobo: lineVat, costKobo: lineCost, discountKobo: lineDiscount, prescriptionId: line.prescriptionId ?? null,
              prescriptionBypassed: !!(product.prescriptionOnly && line.bypassPrescription),
              bypassReason: product.prescriptionOnly && line.bypassPrescription ? line.bypassReason || null : null,
            },
          });
          await applyMovement(tx, {
            tenantId: auth.tenantId, productId: product.id, batchId: pick.batchId, locationId: location.id,
            kind: 'SALE', quantity: -pick.quantity, userId: auth.userId, reference: sale.id, note: `Sale ${sale.number}`,
          });
        }
      }
      if (input.payments.length) {
        await tx.salePayment.createMany({
          data: input.payments.map((p) => ({ tenantId: auth.tenantId, saleId: sale.id, method: p.method, amountKobo: BigInt(p.amountKobo), reference: p.reference || null })),
        });
      }
      if (code && codeKobo > 0n) {
        await tx.discountRedemption.create({ data: { tenantId: auth.tenantId, codeId: code.id, saleId: sale.id, customerId: customer?.id ?? null, discountKobo: codeKobo } });
      }
      if (customer && redeem) {
        await tx.loyaltyEntry.create({ data: { tenantId: auth.tenantId, customerId: customer.id, saleId: sale.id, kind: 'REDEEM', points: -redeem, createdById: auth.userId, note: `Spent on sale ${sale.number}` } });
      }
      if (customer && earned) {
        await tx.loyaltyEntry.create({ data: { tenantId: auth.tenantId, customerId: customer.id, saleId: sale.id, kind: 'EARN', points: earned, createdById: auth.userId, note: `Earned on sale ${sale.number}` } });
      }
      return { sale: await this.dto(tx, await tx.sale.findUniqueOrThrow({ where: { id: sale.id }, include: saleInclude })), created: true };
    });
  }

  /**
   * Every prescription-only line needs a prescription on file for this
   * customer that covers the product and is still valid on the day of sale
   * (one with an image must have the image stored), or the cashier's choice
   * to sell it without one, which the line then records.
   */
  private async checkPrescriptions(
    tx: TenantTx,
    priced: { line: CreateSaleRequest['lines'][number]; product: { id: string; name: string; prescriptionOnly: boolean } }[],
    customerId: string | null,
    saleDay: string,
  ) {
    const needed = priced.filter((x) => x.product.prescriptionOnly && !x.line.bypassPrescription);
    const stray = priced.find((x) => !x.product.prescriptionOnly && x.line.prescriptionId);
    if (stray) throw new BadRequestException(`${stray.product.name} does not need a prescription`);
    if (!needed.length) return;
    const missing = needed.find((x) => !x.line.prescriptionId);
    if (missing) throw new BadRequestException(`${missing.product.name} needs a prescription: upload it, or choose to sell without one`);
    if (!customerId) throw new BadRequestException('A prescription sale needs the customer’s phone number');
    const ids = [...new Set(needed.map((x) => x.line.prescriptionId!))];
    const rows = await tx.prescription.findMany({ where: { id: { in: ids } } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const { line, product } of needed) {
      const rx = byId.get(line.prescriptionId!);
      if (!rx || rx.customerId !== customerId) throw new BadRequestException(`The prescription for ${product.name} is not on file for this customer`);
      if (!rx.productIds.includes(product.id)) throw new BadRequestException(`The prescription on file does not cover ${product.name}`);
      if (toIsoDate(rx.validUntil) < saleDay) throw new BadRequestException(`The prescription for ${product.name} ran out on ${toIsoDate(rx.validUntil)}`);
      if (rx.kind === 'UPLOAD' && !rx.fileMime) throw new BadRequestException(`The prescription image for ${product.name} has not arrived yet`);
    }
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
        const { subtotalKobo: _s, vatKobo: _v, changeKobo: _c, lines: _l, payments: _p, grossKobo: _g, discountCode: _dc, discountKobo: _d,
          pointsRedeemed: _pr, pointsKobo: _pk, pointsEarned: _pe, pointsBalance: _pb, ...summary } = toDto(s);
        return summary;
      });
    });
  }

  get(auth: AuthContext, id: string): Promise<SaleDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const s = await tx.sale.findUnique({ where: { id }, include: saleInclude });
      if (!s) throw new NotFoundException('Sale not found');
      return this.dto(tx, s);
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
        paymentMix: PAYMENT_METHODS.map((m) => ({ method: m, amountKobo: (mix.find((x) => x.method === m)?.v ?? 0n).toString() })),
        byLocation: byLocation
          .map((r) => ({ locationId: r.location_id, name: locName.get(r.location_id) ?? 'Other', salesKobo: r.v.toString(), costKobo: r.c.toString(), count: Number(r.n) }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
  }
}
