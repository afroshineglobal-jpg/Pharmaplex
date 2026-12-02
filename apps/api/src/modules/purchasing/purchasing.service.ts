import { Injectable } from '@nestjs/common';
import type {
  CatalogueItem,
  SaveCatalogueItem,
  SupplierComparison,
  SupplierRating,
  SupplierScorecard,
} from '@pharmaplex/contracts';
import type { TenantTx } from '@pharmaplex/db';
import { RequestContext } from '@pharmaplex/platform';
import { TenantDb } from '../../platform/db/tenant-db';
import { AppError } from '../../platform/http/app-error';
import { supplierScore } from './scoring';

/** How far back delivery performance is counted. */
const WINDOW_DAYS = 365;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Supplier catalogues, ratings and comparison (ADR 0011). Performance comes
 * from the supplier's purchase orders and goods received notes.
 */
@Injectable()
export class PurchasingService {
  constructor(private readonly db: TenantDb) {}

  // Catalogue

  catalogue(supplierId: string): Promise<CatalogueItem[]> {
    return this.db.read(async (tx) => {
      await this.supplierOrThrow(tx, supplierId);
      const rows = await tx.supplierPrice.findMany({
        where: { supplierId },
        include: { product: true },
        orderBy: { product: { name: 'asc' } },
      });
      const best = await this.bestPrices(
        tx,
        rows.map((r) => r.productId),
      );
      return rows.map((r) => ({
        productId: r.productId,
        sku: r.product.sku,
        name: r.product.name,
        packSize: r.product.packSize,
        unitName: r.product.unitName,
        packCostKobo: r.packCostKobo.toString(),
        minPacks: r.minPacks,
        leadTimeDays: r.leadTimeDays,
        supplierSku: r.supplierSku,
        usualCostKobo: r.product.packCostKobo.toString(),
        bestPriceKobo: (best.get(r.productId) ?? r.packCostKobo).toString(),
        updatedAt: r.updatedAt.toISOString(),
      }));
    });
  }

  async saveItem(supplierId: string, productId: string, input: SaveCatalogueItem): Promise<void> {
    const { tenantId } = RequestContext.requireTenant();
    await this.db.run(async (tx) => {
      await this.supplierOrThrow(tx, supplierId);
      if (!(await tx.product.findUnique({ where: { id: productId } }))) throw AppError.notFound('No such product');
      const data = {
        packCostKobo: BigInt(input.packCostKobo),
        minPacks: input.minPacks ?? 1,
        leadTimeDays: input.leadTimeDays ?? null,
        supplierSku: input.supplierSku || null,
      };
      await tx.supplierPrice.upsert({
        where: { supplierId_productId: { supplierId, productId } },
        create: { tenantId, supplierId, productId, ...data },
        update: data,
      });
    });
  }

  async removeItem(supplierId: string, productId: string): Promise<void> {
    await this.db.run((tx) => tx.supplierPrice.deleteMany({ where: { supplierId, productId } }));
  }

  // Ratings

  async rate(supplierId: string, input: SupplierRating): Promise<SupplierScorecard> {
    await this.db.run(async (tx) => {
      await this.supplierOrThrow(tx, supplierId);
      await tx.supplier.update({
        where: { id: supplierId },
        data: { ownerRating: input.stars, ratingNote: input.note || null },
      });
    });
    const cards = await this.scorecards();
    return cards.find((c) => c.supplierId === supplierId)!;
  }

  scorecards(): Promise<SupplierScorecard[]> {
    return this.db.read((tx) => this.buildScorecards(tx));
  }

  /** Every active supplier with its price for each product asked about, and its rating. */
  compare(productIds: string[]): Promise<SupplierComparison> {
    return this.db.read(async (tx) => {
      const [cards, prices, products] = await Promise.all([
        this.buildScorecards(tx),
        tx.supplierPrice.findMany({ where: { productId: { in: productIds } } }),
        tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, packCostKobo: true } }),
      ]);
      return {
        usualCostKobo: Object.fromEntries(products.map((p) => [p.id, p.packCostKobo.toString()])),
        suppliers: cards.map((c) => ({
          ...c,
          prices: Object.fromEntries(
            prices
              .filter((p) => p.supplierId === c.supplierId)
              .map((p) => [
                p.productId,
                { packCostKobo: p.packCostKobo.toString(), minPacks: p.minPacks, leadTimeDays: p.leadTimeDays },
              ]),
          ),
        })),
      };
    });
  }

  private async buildScorecards(tx: TenantTx): Promise<SupplierScorecard[]> {
    const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);
    const today = isoDay(new Date());
    const [suppliers, orders, prices] = await Promise.all([
      tx.supplier.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
      tx.purchaseOrder.findMany({
        where: { status: { notIn: ['DRAFT', 'CANCELLED'] }, sentAt: { gte: since } },
        select: {
          supplierId: true,
          expectedDate: true,
          lines: { select: { orderedPacks: true, receivedPacks: true } },
          receipts: { select: { createdAt: true }, orderBy: { createdAt: 'asc' }, take: 1 },
        },
      }),
      tx.supplierPrice.findMany({ select: { supplierId: true, productId: true, packCostKobo: true } }),
    ]);

    // Cheapest price per product, over products that at least two suppliers price.
    const byProduct = new Map<string, bigint[]>();
    for (const p of prices) byProduct.set(p.productId, [...(byProduct.get(p.productId) ?? []), p.packCostKobo]);
    const cheapest = new Map<string, bigint>();
    for (const [id, list] of byProduct)
      if (list.length > 1)
        cheapest.set(
          id,
          list.reduce((a, b) => (b < a ? b : a)),
        );

    return suppliers.map((s) => {
      const mine = orders.filter((o) => o.supplierId === s.id);
      const delivered = mine.filter((o) => o.receipts.length > 0 && o.expectedDate);
      const onTime = delivered.filter((o) => isoDay(o.receipts[0]!.createdAt) <= isoDay(o.expectedDate!)).length;
      const due = mine.filter((o) => o.receipts.length > 0 || (o.expectedDate && isoDay(o.expectedDate) < today));
      const ordered = due.reduce((t, o) => t + o.lines.reduce((x, l) => x + l.orderedPacks, 0), 0);
      const received = due.reduce(
        (t, o) => t + o.lines.reduce((x, l) => x + Math.min(l.receivedPacks, l.orderedPacks), 0),
        0,
      );
      const compared = prices.filter((p) => p.supplierId === s.id && cheapest.has(p.productId));
      const priceIndex = compared.length
        ? Math.round(
            (compared.reduce((t, p) => t + Number(cheapest.get(p.productId)!) / Number(p.packCostKobo), 0) /
              compared.length) *
              100,
          )
        : null;
      const parts = {
        onTimePercent: delivered.length ? Math.round((onTime * 100) / delivered.length) : null,
        fillRatePercent: ordered ? Math.round((received * 100) / ordered) : null,
        priceIndex,
        ownerStars: s.ownerRating,
      };
      return {
        supplierId: s.id,
        name: s.name,
        city: s.city,
        leadTimeDays: s.leadTimeDays,
        paymentTermsDays: s.paymentTermsDays,
        deliveries: delivered.length,
        ...parts,
        ownerNote: s.ratingNote,
        score: supplierScore(parts),
        catalogueSize: prices.filter((p) => p.supplierId === s.id).length,
      };
    });
  }

  private async bestPrices(tx: TenantTx, productIds: string[]) {
    const rows = await tx.supplierPrice.groupBy({
      by: ['productId'],
      where: { productId: { in: productIds } },
      _min: { packCostKobo: true },
    });
    return new Map(rows.map((r) => [r.productId, r._min.packCostKobo!]));
  }

  private async supplierOrThrow(tx: TenantTx, id: string) {
    const s = await tx.supplier.findUnique({ where: { id } });
    if (!s) throw AppError.notFound('No such supplier');
    return s;
  }
}
