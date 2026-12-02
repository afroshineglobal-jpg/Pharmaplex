import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AdjustStockRequest,
  BatchHistoryDto,
  ExpiringBatchDto,
  LocationDto,
  ProductStockDto,
  ReceiveStockRequest,
  StockRowDto,
  TransferResultDto,
  TransferStockRequest,
} from '@pharmaplex/contracts';
import { InsufficientStockError, pickFefo } from '@pharmaplex/domain';
import { randomUUID } from 'node:crypto';
import type { AuthContext } from '../auth/auth.types';
import { Prisma } from '@pharmaplex/db';
import { PrismaService, TenantTx } from '../prisma/prisma.service';
import { applyMovement, findOrCreateBatch } from './ledger';
import { addDays, daysBetween, lagosToday, toIsoDate } from './lagos-date';

interface StockRowRaw {
  product_id: string;
  sku: string;
  name: string;
  generic_name: string;
  category: string;
  unit_name: string;
  pack_size: number;
  pack_price_kobo: bigint;
  pack_cost_kobo: bigint;
  reorder_level: number;
  on_hand: bigint;
  nearest_expiry: Date | null;
  batch_count: bigint;
}

function toStockRow(r: StockRowRaw): StockRowDto {
  return {
    productId: r.product_id,
    sku: r.sku,
    name: r.name,
    genericName: r.generic_name,
    category: r.category,
    unitName: r.unit_name,
    packSize: r.pack_size,
    packPriceKobo: r.pack_price_kobo.toString(),
    packCostKobo: r.pack_cost_kobo.toString(),
    reorderLevel: r.reorder_level,
    onHand: Number(r.on_hand),
    nearestExpiry: r.nearest_expiry ? toIsoDate(r.nearest_expiry) : null,
    batchCount: Number(r.batch_count),
    shelfCode: null,
  };
}

@Injectable()
export class StockService {
  constructor(private readonly prisma: PrismaService) {}

  /** Non-owners may only move stock at their own location. */
  assertCanActAt(auth: AuthContext, locationId: string) {
    if (auth.role !== 'OWNER' && auth.locationId !== locationId) {
      throw new ForbiddenException('You can only change stock at your own location');
    }
  }

  locations(auth: AuthContext): Promise<LocationDto[]> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      // Closed locations (Settings) keep their history but are not offered anywhere.
      const rows = await tx.location.findMany({ where: { active: true }, orderBy: [{ kind: 'desc' }, { name: 'asc' }] });
      return rows.map((l) => ({ id: l.id, name: l.name, kind: l.kind, city: l.city }));
    });
  }

  private async stockRows(tx: TenantTx, opts: { locationId?: string; search?: string; productId?: string; today: string }) {
    const loc = opts.locationId ? Prisma.sql`AND l.location_id = ${opts.locationId}::uuid` : Prisma.empty;
    const prod = opts.productId ? Prisma.sql`AND p.id = ${opts.productId}::uuid` : Prisma.empty;
    const term = opts.search?.trim();
    const search = term
      ? Prisma.sql`AND (p.name ILIKE ${'%' + term + '%'} OR p.generic_name ILIKE ${'%' + term + '%'}
                     OR p.sku ILIKE ${'%' + term + '%'} OR p.barcode = ${term})`
      : Prisma.empty;
    return tx.$queryRaw<StockRowRaw[]>`
      SELECT p.id AS product_id, p.sku, p.name, p.generic_name, p.category, p.unit_name, p.pack_size,
             p.pack_price_kobo, p.pack_cost_kobo, p.reorder_level,
             COALESCE(SUM(l.quantity), 0) AS on_hand,
             MIN(b.expiry_date) FILTER (WHERE l.quantity > 0 AND b.expiry_date > ${opts.today}::date) AS nearest_expiry,
             COUNT(DISTINCT l.batch_id) FILTER (WHERE l.quantity > 0) AS batch_count
      FROM products p
      LEFT JOIN stock_levels l ON l.product_id = p.id ${loc}
      LEFT JOIN batches b ON b.id = l.batch_id
      WHERE p.active ${prod} ${search}
      GROUP BY p.id
      ORDER BY p.name
      LIMIT 500`;
  }

  stock(auth: AuthContext, locationId?: string, search?: string): Promise<StockRowDto[]> {
    return this.prisma.withTenant(auth.tenantId, async (tx) =>
    {
      const rows = (await this.stockRows(tx, { locationId, search, today: lagosToday() })).map(toStockRow);
      if (!locationId) return rows;
      const placements = await tx.productPlacement.findMany({ where: { locationId }, include: { shelf: true } });
      const code = new Map(placements.map((p) => [p.productId, p.shelf.code]));
      return rows.map((r) => ({ ...r, shelfCode: code.get(r.productId) ?? null }));
    });
  }

  productStock(auth: AuthContext, productId: string): Promise<ProductStockDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const [row] = await this.stockRows(tx, { productId, today: lagosToday() });
      if (!row) throw new NotFoundException('Product not found');
      const levels = await tx.stockLevel.findMany({
        where: { productId, quantity: { gt: 0 } },
        include: { batch: true, location: true },
        orderBy: [{ batch: { expiryDate: 'asc' } }, { location: { name: 'asc' } }],
      });
      const placements = await tx.productPlacement.findMany({ where: { productId }, include: { shelf: true } });
      return {
        placements: placements.map((p) => ({ locationId: p.locationId, shelfId: p.shelfId, shelfCode: p.shelf.code, rack: p.shelf.rack })),
        product: toStockRow(row),
        batches: levels.map((l) => ({
          batchId: l.batchId,
          batchNumber: l.batch.batchNumber,
          expiryDate: toIsoDate(l.batch.expiryDate),
          locationId: l.locationId,
          locationName: l.location.name,
          quantity: l.quantity,
        })),
      };
    });
  }

  receive(auth: AuthContext, input: ReceiveStockRequest): Promise<{ batchId: string }> {
    this.assertCanActAt(auth, input.locationId);
    if (input.expiryDate <= lagosToday()) throw new BadRequestException('This batch has already expired');
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const location = await tx.location.findUnique({ where: { id: input.locationId } });
      const product = await tx.product.findUnique({ where: { id: input.productId } });
      if (!location || !product) throw new NotFoundException('Location or product not found');

      const batch = await findOrCreateBatch(tx, {
        tenantId: auth.tenantId, productId: product.id, batchNumber: input.batchNumber, expiryDate: input.expiryDate,
      });
      await applyMovement(tx, {
        tenantId: auth.tenantId, productId: product.id, batchId: batch.id, locationId: location.id,
        kind: 'RECEIPT', quantity: input.quantity, userId: auth.userId, note: input.note,
      });
      return { batchId: batch.id };
    });
  }

  adjust(auth: AuthContext, input: AdjustStockRequest): Promise<{ ok: true }> {
    this.assertCanActAt(auth, input.locationId);
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const batch = await tx.batch.findUnique({ where: { id: input.batchId } });
      if (!batch) throw new NotFoundException('Batch not found');
      await applyMovement(tx, {
        tenantId: auth.tenantId, productId: batch.productId, batchId: batch.id, locationId: input.locationId,
        kind: 'ADJUSTMENT', quantity: input.quantity, userId: auth.userId, reason: input.reason, note: input.note,
      });
      return { ok: true as const };
    });
  }

  transfer(auth: AuthContext, input: TransferStockRequest): Promise<TransferResultDto> {
    this.assertCanActAt(auth, input.fromLocationId);
    const today = lagosToday();
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const locations = await tx.location.findMany({ where: { id: { in: [input.fromLocationId, input.toLocationId] } } });
      if (locations.length !== 2) throw new NotFoundException('Location not found');

      // Lock this product's stock at the source so two transfers cannot pick the same units.
      const rows = await tx.$queryRaw<{ batch_id: string; batch_number: string; expiry_date: Date; quantity: number }[]>`
        SELECT l.batch_id, b.batch_number, b.expiry_date, l.quantity
        FROM stock_levels l JOIN batches b ON b.id = l.batch_id
        WHERE l.location_id = ${input.fromLocationId}::uuid AND l.product_id = ${input.productId}::uuid AND l.quantity > 0
        FOR UPDATE OF l`;

      let picks;
      try {
        picks = pickFefo(
          rows.map((r) => ({ batchId: r.batch_id, batchNumber: r.batch_number, expiryDate: toIsoDate(r.expiry_date), available: r.quantity })),
          input.quantity,
          today,
        );
      } catch (err) {
        if (err instanceof InsufficientStockError) {
          throw new ConflictException(`Only ${err.available} unexpired units are available at the source`);
        }
        throw err;
      }

      const reference = randomUUID();
      for (const p of picks) {
        const base = { tenantId: auth.tenantId, productId: input.productId, batchId: p.batchId, userId: auth.userId, reference, note: input.note };
        await applyMovement(tx, { ...base, locationId: input.fromLocationId, kind: 'TRANSFER_OUT', quantity: -p.quantity });
        await applyMovement(tx, { ...base, locationId: input.toLocationId, kind: 'TRANSFER_IN', quantity: p.quantity });
      }
      return { reference, picks: picks.map(({ batchId, batchNumber, expiryDate, quantity }) => ({ batchId, batchNumber, expiryDate, quantity })) };
    });
  }

  batchHistory(auth: AuthContext, batchId: string): Promise<BatchHistoryDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const batch = await tx.batch.findUnique({ where: { id: batchId }, include: { product: true } });
      if (!batch) throw new NotFoundException('Batch not found');
      const movements = await tx.stockMovement.findMany({
        where: { batchId },
        include: { location: true, user: true },
        orderBy: { createdAt: 'asc' },
      });
      return {
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        expiryDate: toIsoDate(batch.expiryDate),
        productName: batch.product.name,
        unitName: batch.product.unitName,
        movements: movements.map((m) => ({
          id: m.id, kind: m.kind, quantity: m.quantity, locationName: m.location.name, reason: m.reason,
          note: m.note, reference: m.reference, userName: m.user.fullName, createdAt: m.createdAt.toISOString(),
        })),
      };
    });
  }

  expiring(auth: AuthContext, days: number, locationId?: string): Promise<ExpiringBatchDto[]> {
    const today = lagosToday();
    const until = addDays(today, days);
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const levels = await tx.stockLevel.findMany({
        where: { quantity: { gt: 0 }, ...(locationId ? { locationId } : {}), batch: { expiryDate: { lte: new Date(`${until}T00:00:00Z`) } } },
        include: { batch: true, location: true, product: true },
        orderBy: [{ batch: { expiryDate: 'asc' } }, { location: { name: 'asc' } }],
      });
      return levels.map((l) => {
        const expiryDate = toIsoDate(l.batch.expiryDate);
        return {
          batchId: l.batchId, batchNumber: l.batch.batchNumber, expiryDate, daysLeft: daysBetween(today, expiryDate),
          productId: l.productId, productName: l.product.name, unitName: l.product.unitName, packSize: l.product.packSize,
          locationId: l.locationId, locationName: l.location.name, quantity: l.quantity,
          valueKobo: ((BigInt(l.quantity) * l.product.packCostKobo) / BigInt(l.product.packSize)).toString(),
        };
      });
    });
  }
}
