import { PAYMENT_METHODS } from '@pharmaplex/contracts';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { CloseShiftRequest, OpenShiftRequest, PaymentMethod, ShiftDto, TillProductDto } from '@pharmaplex/contracts';
import type { AuthContext } from '../auth/auth.types';
import { PrismaService, TenantTx } from '../prisma/prisma.service';
import { lagosToday } from '../stock/lagos-date';

@Injectable()
export class ShiftsService {
  constructor(private readonly prisma: PrismaService) {}

  private assertCanSellAt(auth: AuthContext, locationId: string) {
    if (auth.role !== 'OWNER' && auth.locationId !== locationId) throw new ForbiddenException('You can only use the till at your own location');
  }

  /** Totals for a shift, worked out from its sales. */
  async report(tx: TenantTx, id: string): Promise<ShiftDto> {
    const s = await tx.shift.findUnique({ where: { id }, include: { location: true, cashier: true } });
    if (!s) throw new NotFoundException('Shift not found');
    const [totals] = await tx.$queryRaw<{ n: bigint; v: bigint | null; change: bigint | null }[]>`
      SELECT COUNT(*) AS n, SUM(total_kobo)::bigint AS v, SUM(change_kobo)::bigint AS change FROM sales WHERE shift_id = ${id}::uuid`;
    const methods = await tx.$queryRaw<{ method: PaymentMethod; v: bigint }[]>`
      SELECT p.method, SUM(p.amount_kobo)::bigint AS v FROM sale_payments p JOIN sales s ON s.id = p.sale_id
      WHERE s.shift_id = ${id}::uuid GROUP BY 1`;
    const change = totals?.change ?? 0n;
    const kept = (m: PaymentMethod) => (methods.find((x) => x.method === m)?.v ?? 0n) - (m === 'CASH' ? change : 0n);
    const expected = s.expectedCashKobo ?? s.openingFloatKobo + kept('CASH');
    return {
      id: s.id, locationId: s.locationId, locationName: s.location.name, cashierName: s.cashier.fullName,
      openedAt: s.openedAt.toISOString(), closedAt: s.closedAt?.toISOString() ?? null,
      openingFloatKobo: s.openingFloatKobo.toString(), salesCount: Number(totals?.n ?? 0), salesKobo: (totals?.v ?? 0n).toString(),
      byMethod: PAYMENT_METHODS.map((m) => ({ method: m, amountKobo: kept(m).toString() })),
      expectedCashKobo: expected.toString(),
      countedCashKobo: s.countedCashKobo?.toString() ?? null,
      differenceKobo: s.countedCashKobo !== null ? (s.countedCashKobo - expected).toString() : null,
      note: s.note,
    };
  }

  current(auth: AuthContext): Promise<ShiftDto | null> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const s = await tx.shift.findFirst({ where: { cashierId: auth.userId, closedAt: null } });
      return s ? this.report(tx, s.id) : null;
    });
  }

  get(auth: AuthContext, id: string): Promise<ShiftDto> {
    return this.prisma.withTenant(auth.tenantId, (tx) => this.report(tx, id));
  }

  list(auth: AuthContext, locationId?: string): Promise<ShiftDto[]> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const rows = await tx.shift.findMany({
        where: { ...(locationId ? { locationId } : {}), ...(auth.role === 'CASHIER' ? { cashierId: auth.userId } : {}) },
        orderBy: { openedAt: 'desc' }, take: 50,
      });
      const out: ShiftDto[] = [];
      for (const r of rows) out.push(await this.report(tx, r.id));
      return out;
    });
  }

  open(auth: AuthContext, input: OpenShiftRequest): Promise<ShiftDto> {
    this.assertCanSellAt(auth, input.locationId);
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const existing = await tx.shift.findFirst({ where: { cashierId: auth.userId, closedAt: null }, include: { location: true } });
      if (existing) throw new ConflictException(`You already have a shift open at ${existing.location.name}. Close it first.`);
      const location = await tx.location.findUnique({ where: { id: input.locationId } });
      if (!location || location.kind !== 'BRANCH') throw new NotFoundException('Branch not found');
      const s = await tx.shift.create({
        data: { tenantId: auth.tenantId, locationId: location.id, cashierId: auth.userId, openingFloatKobo: BigInt(input.openingFloatKobo) },
      });
      return this.report(tx, s.id);
    });
  }

  close(auth: AuthContext, id: string, input: CloseShiftRequest): Promise<ShiftDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM shifts WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await tx.shift.findUnique({ where: { id } });
      if (!s) throw new NotFoundException('Shift not found');
      if (s.cashierId !== auth.userId && auth.role !== 'OWNER') throw new ForbiddenException('Only the cashier or the owner can close this shift');
      if (s.closedAt) throw new ConflictException('This shift is already closed');
      const open = await this.report(tx, id);
      await tx.shift.update({
        where: { id },
        data: { closedAt: new Date(), expectedCashKobo: BigInt(open.expectedCashKobo), countedCashKobo: BigInt(input.countedCashKobo), note: input.note || null },
      });
      return this.report(tx, id);
    });
  }

  /** Every active product with what is on hand (unexpired) at the branch, for the till's product list. */
  catalogue(auth: AuthContext, locationId: string): Promise<TillProductDto[]> {
    const today = lagosToday();
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const rows = await tx.$queryRaw<{
        id: string; sku: string; name: string; generic_name: string; barcode: string | null; category: string; unit_name: string;
        pack_size: number; pack_price_kobo: bigint; pack_cost_kobo: bigint; sell_loose_units: boolean; vat_exempt: boolean;
        prescription_only: boolean; on_hand: bigint; shelf_code: string | null;
        strength: string | null; dosage_form: string; manufacturer: string | null; description: string | null; uses: string | null;
      }[]>`
        SELECT p.id, p.sku, p.name, p.generic_name, p.barcode, p.category, p.unit_name, p.pack_size, p.pack_price_kobo,
               p.pack_cost_kobo, p.sell_loose_units, p.vat_exempt, p.prescription_only,
               p.strength, p.dosage_form, p.manufacturer, p.description, p.uses,
               COALESCE((SELECT SUM(l.quantity) FROM stock_levels l JOIN batches b ON b.id = l.batch_id
                         WHERE l.product_id = p.id AND l.location_id = ${locationId}::uuid AND b.expiry_date > ${today}::date), 0) AS on_hand,
               (SELECT s.code FROM product_placements pp JOIN shelves s ON s.id = pp.shelf_id
                 WHERE pp.product_id = p.id AND pp.location_id = ${locationId}::uuid) AS shelf_code
        FROM products p WHERE p.active ORDER BY p.name`;
      return rows.map((r) => ({
        productId: r.id, sku: r.sku, name: r.name, genericName: r.generic_name, barcode: r.barcode, category: r.category,
        unitName: r.unit_name, packSize: r.pack_size, packPriceKobo: r.pack_price_kobo.toString(), packCostKobo: r.pack_cost_kobo.toString(),
        sellLooseUnits: r.sell_loose_units, vatExempt: r.vat_exempt, prescriptionOnly: r.prescription_only, onHand: Number(r.on_hand), shelfCode: r.shelf_code,
        strength: r.strength, dosageForm: r.dosage_form, manufacturer: r.manufacturer, description: r.description, uses: r.uses,
      }));
    });
  }
}
