import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreatePurchaseOrderRequest, CreateSupplierRequest, GoodsReceiptDto, OrdersFromSuggestionsRequest,
  PurchaseOrderDto, PurchaseOrderStatus, PurchaseOrderSummaryDto, ReceiveGoodsRequest, ReorderSuggestionDto,
  SupplierDto, UpdatePurchaseOrderRequest,
} from '@pharmaplex/contracts';
import { suggestReorderPacks } from '@pharmaplex/domain';
import type { AuthContext } from '../auth/auth.types';
import { Prisma } from '@pharmaplex/db';
import { PrismaService, TenantTx } from '../prisma/prisma.service';
import { addDays, lagosToday, toIsoDate } from '../stock/lagos-date';
import { applyMovement, findOrCreateBatch } from '../stock/ledger';

/** Orders whose goods are still expected. Drafts count as "on order" for suggestions. */
const OPEN: PurchaseOrderStatus[] = ['SENT', 'PARTLY_RECEIVED'];

const orderInclude = {
  supplier: true,
  location: true,
  createdBy: true,
  lines: { include: { product: true }, orderBy: { product: { name: 'asc' } } },
  receipts: {
    include: { receivedBy: true, lines: { include: { batch: true, product: true } } },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.PurchaseOrderInclude;

type OrderWithAll = Prisma.PurchaseOrderGetPayload<{ include: typeof orderInclude }>;
type OrderForSummary = Prisma.PurchaseOrderGetPayload<{ include: { supplier: true; location: true; lines: true } }>;

function summary(o: OrderForSummary): PurchaseOrderSummaryDto {
  const total = o.lines.reduce((t, l) => t + l.packCostKobo * BigInt(l.orderedPacks), 0n);
  const ordered = o.lines.reduce((t, l) => t + l.orderedPacks, 0);
  const received = o.lines.reduce((t, l) => t + l.receivedPacks, 0);
  return {
    id: o.id, number: o.number, status: o.status,
    supplierId: o.supplierId, supplierName: o.supplier.name,
    locationId: o.locationId, locationName: o.location.name,
    expectedDate: o.expectedDate ? toIsoDate(o.expectedDate) : null,
    lineCount: o.lines.length, totalKobo: total.toString(),
    receivedPercent: ordered ? Math.floor((received * 100) / ordered) : 0,
    createdAt: o.createdAt.toISOString(), sentAt: o.sentAt?.toISOString() ?? null,
  };
}

@Injectable()
export class ProcurementService {
  constructor(private readonly prisma: PrismaService) {}

  private assertCanActAt(auth: AuthContext, locationId: string) {
    if (auth.role !== 'OWNER' && auth.locationId !== locationId) {
      throw new ForbiddenException('You can only order for your own location');
    }
  }

  /** Next PO-000001 / GRN-000001 number for this tenant. The lock makes numbers unique under concurrency. */
  private async nextNumber(tx: TenantTx, tenantId: string, kind: 'PO' | 'GRN'): Promise<string> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId + ':' + kind}))`;
    const rows = kind === 'PO'
      ? await tx.$queryRaw<{ n: number }[]>`SELECT COALESCE(MAX(substring(number from 4)::int), 0) + 1 AS n FROM purchase_orders`
      : await tx.$queryRaw<{ n: number }[]>`SELECT COALESCE(MAX(substring(number from 5)::int), 0) + 1 AS n FROM goods_receipts`;
    return `${kind}-${String(rows[0]!.n).padStart(6, '0')}`;
  }

  // ---- suppliers ----

  suppliers(auth: AuthContext): Promise<SupplierDto[]> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const rows = await tx.supplier.findMany({
        where: { active: true },
        include: { _count: { select: { products: true, orders: { where: { status: { in: OPEN } } } } } },
        orderBy: { name: 'asc' },
      });
      return rows.map((s) => this.supplierDto(s, s._count.products, s._count.orders));
    });
  }

  private supplierDto(
    s: { id: string; name: string; contactName: string | null; phone: string | null; email: string | null; address: string | null; city: string; paymentTermsDays: number; leadTimeDays: number },
    productCount = 0,
    openOrderCount = 0,
  ): SupplierDto {
    return {
      id: s.id, name: s.name, contactName: s.contactName, phone: s.phone, email: s.email, address: s.address,
      city: s.city, paymentTermsDays: s.paymentTermsDays, leadTimeDays: s.leadTimeDays, productCount, openOrderCount,
    };
  }

  createSupplier(auth: AuthContext, input: CreateSupplierRequest): Promise<SupplierDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const exists = await tx.supplier.findFirst({ where: { name: { equals: input.name, mode: 'insensitive' } } });
      if (exists) throw new ConflictException(`There is already a supplier called ${exists.name}`);
      const s = await tx.supplier.create({
        data: {
          tenantId: auth.tenantId, name: input.name, contactName: input.contactName || null, phone: input.phone || null,
          email: input.email || null, address: input.address || null, city: input.city,
          paymentTermsDays: input.paymentTermsDays ?? 30, leadTimeDays: input.leadTimeDays ?? 3,
        },
      });
      return this.supplierDto(s);
    });
  }

  // ---- purchase orders ----

  orders(auth: AuthContext, f: { status?: string; locationId?: string; supplierId?: string }): Promise<PurchaseOrderSummaryDto[]> {
    const statuses = f.status === 'OPEN' ? OPEN : f.status ? [f.status as PurchaseOrderStatus] : undefined;
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const rows = await tx.purchaseOrder.findMany({
        where: {
          ...(statuses ? { status: { in: statuses } } : {}),
          ...(f.locationId ? { locationId: f.locationId } : {}),
          ...(f.supplierId ? { supplierId: f.supplierId } : {}),
        },
        include: { supplier: true, location: true, lines: true },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      return rows.map(summary);
    });
  }

  order(auth: AuthContext, id: string): Promise<PurchaseOrderDto> {
    return this.prisma.withTenant(auth.tenantId, (tx) => this.loadOrder(tx, id));
  }

  private async loadOrder(tx: TenantTx, id: string): Promise<PurchaseOrderDto> {
    const o: OrderWithAll | null = await tx.purchaseOrder.findUnique({ where: { id }, include: orderInclude });
    if (!o) throw new NotFoundException('Purchase order not found');
    const receipts: GoodsReceiptDto[] = o.receipts.map((r) => ({
      id: r.id, number: r.number, createdAt: r.createdAt.toISOString(), receivedByName: r.receivedBy.fullName,
      supplierInvoice: r.supplierInvoice, note: r.note,
      lines: r.lines.map((l) => ({
        productName: l.product.name, batchId: l.batchId, batchNumber: l.batch.batchNumber,
        expiryDate: toIsoDate(l.batch.expiryDate), packs: l.packs,
      })),
    }));
    // Where each product is put away at the receiving location.
    const placements = await tx.productPlacement.findMany({
      where: { locationId: o.locationId, productId: { in: o.lines.map((l) => l.productId) } }, include: { shelf: true },
    });
    const shelfOf = new Map(placements.map((p) => [p.productId, p.shelf.code]));
    return {
      ...summary(o),
      note: o.note,
      createdByName: o.createdBy.fullName,
      supplier: this.supplierDto(o.supplier),
      locationCity: o.location.city,
      lines: o.lines.map((l) => ({
        id: l.id, productId: l.productId, sku: l.product.sku, name: l.product.name, packSize: l.product.packSize,
        unitName: l.product.unitName, orderedPacks: l.orderedPacks, receivedPacks: l.receivedPacks,
        packCostKobo: l.packCostKobo.toString(), lineTotalKobo: (l.packCostKobo * BigInt(l.orderedPacks)).toString(),
        shelfCode: shelfOf.get(l.productId) ?? null,
      })),
      receipts,
    };
  }

  /** Order lines priced from the supplier's catalogue (ADR 0011), else the product's usual cost, unless a price is given. */
  private async lineData(tx: TenantTx, tenantId: string, supplierId: string, lines: CreatePurchaseOrderRequest['lines']) {
    const ids = lines.map((l) => l.productId);
    const products = await tx.product.findMany({ where: { id: { in: ids }, active: true } });
    if (products.length !== lines.length) throw new BadRequestException('One of the products was not found');
    const byId = new Map(products.map((p) => [p.id, p]));
    const catalogue = new Map(
      (await tx.supplierPrice.findMany({ where: { supplierId, productId: { in: ids } } })).map((p) => [p.productId, p.packCostKobo]),
    );
    return lines.map((l) => ({
      tenantId, productId: l.productId, orderedPacks: l.packs,
      packCostKobo: l.packCostKobo !== undefined ? BigInt(l.packCostKobo) : catalogue.get(l.productId) ?? byId.get(l.productId)!.packCostKobo,
    }));
  }

  createOrder(auth: AuthContext, input: CreatePurchaseOrderRequest): Promise<PurchaseOrderDto> {
    this.assertCanActAt(auth, input.locationId);
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, active: true } });
      const location = await tx.location.findUnique({ where: { id: input.locationId } });
      if (!supplier || !location) throw new NotFoundException('Supplier or location not found');
      const lines = await this.lineData(tx, auth.tenantId, supplier.id, input.lines);
      const order = await tx.purchaseOrder.create({
        data: {
          tenantId: auth.tenantId, number: await this.nextNumber(tx, auth.tenantId, 'PO'), supplierId: supplier.id,
          locationId: location.id, createdById: auth.userId, note: input.note || null,
          expectedDate: input.expectedDate ? new Date(`${input.expectedDate}T00:00:00Z`) : null,
        },
      });
      await tx.purchaseOrderLine.createMany({ data: lines.map((l) => ({ ...l, purchaseOrderId: order.id })) });
      return this.loadOrder(tx, order.id);
    });
  }

  private async lockOrder(tx: TenantTx, auth: AuthContext, id: string) {
    await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
    const order = await tx.purchaseOrder.findUnique({ where: { id }, include: { lines: { include: { product: true } }, supplier: true } });
    if (!order) throw new NotFoundException('Purchase order not found');
    this.assertCanActAt(auth, order.locationId);
    return order;
  }

  updateOrder(auth: AuthContext, id: string, input: UpdatePurchaseOrderRequest): Promise<PurchaseOrderDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const order = await this.lockOrder(tx, auth, id);
      if (order.status !== 'DRAFT') throw new ConflictException('Only a draft order can be changed');
      if (input.lines) {
        const lines = await this.lineData(tx, auth.tenantId, order.supplierId, input.lines);
        await tx.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: id } });
        await tx.purchaseOrderLine.createMany({ data: lines.map((l) => ({ ...l, purchaseOrderId: id })) });
      }
      await tx.purchaseOrder.update({
        where: { id },
        data: {
          ...(input.note !== undefined ? { note: input.note || null } : {}),
          ...(input.expectedDate !== undefined
            ? { expectedDate: input.expectedDate ? new Date(`${input.expectedDate}T00:00:00Z`) : null } : {}),
        },
      });
      return this.loadOrder(tx, id);
    });
  }

  sendOrder(auth: AuthContext, id: string): Promise<PurchaseOrderDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const order = await this.lockOrder(tx, auth, id);
      if (order.status !== 'DRAFT') throw new ConflictException('This order has already been sent');
      if (order.lines.length === 0) throw new BadRequestException('Add at least one product before sending');
      const expected = order.expectedDate ?? new Date(`${addDays(lagosToday(), order.supplier.leadTimeDays)}T00:00:00Z`);
      await tx.purchaseOrder.update({ where: { id }, data: { status: 'SENT', sentAt: new Date(), expectedDate: expected } });
      return this.loadOrder(tx, id);
    });
  }

  cancelOrder(auth: AuthContext, id: string): Promise<PurchaseOrderDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const order = await this.lockOrder(tx, auth, id);
      if (order.status !== 'DRAFT' && order.status !== 'SENT') {
        throw new ConflictException('An order with goods already received cannot be cancelled');
      }
      await tx.purchaseOrder.update({ where: { id }, data: { status: 'CANCELLED' } });
      return this.loadOrder(tx, id);
    });
  }

  /**
   * Record a delivery: each line names a batch and its expiry. Stock goes into
   * the ledger at the order's location, in the same transaction as the goods
   * received note, and the order moves to partly or fully received.
   */
  receiveGoods(auth: AuthContext, id: string, input: ReceiveGoodsRequest): Promise<PurchaseOrderDto> {
    const today = lagosToday();
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const order = await this.lockOrder(tx, auth, id);
      if (order.status !== 'SENT' && order.status !== 'PARTLY_RECEIVED') {
        throw new ConflictException(order.status === 'DRAFT' ? 'Send the order before receiving goods' : 'This order is closed');
      }
      const lines = new Map(order.lines.map((l) => [l.id, l]));
      const incoming = new Map<string, number>();
      for (const r of input.lines) {
        const line = lines.get(r.lineId);
        if (!line) throw new BadRequestException('A line does not belong to this order');
        if (r.expiryDate <= today) throw new BadRequestException(`Batch ${r.batchNumber.toUpperCase()} of ${line.product.name} has already expired`);
        incoming.set(r.lineId, (incoming.get(r.lineId) ?? 0) + r.packs);
      }
      for (const [lineId, packs] of incoming) {
        const line = lines.get(lineId)!;
        const left = line.orderedPacks - line.receivedPacks;
        if (packs > left) throw new ConflictException(`Only ${left} ${left === 1 ? 'pack is' : 'packs are'} still to come for ${line.product.name}`);
      }

      const receipt = await tx.goodsReceipt.create({
        data: {
          tenantId: auth.tenantId, number: await this.nextNumber(tx, auth.tenantId, 'GRN'), purchaseOrderId: id,
          locationId: order.locationId, receivedById: auth.userId,
          supplierInvoice: input.supplierInvoice || null, note: input.note || null,
        },
      });
      for (const r of input.lines) {
        const line = lines.get(r.lineId)!;
        const batch = await findOrCreateBatch(tx, {
          tenantId: auth.tenantId, productId: line.productId, batchNumber: r.batchNumber, expiryDate: r.expiryDate,
        });
        await tx.goodsReceiptLine.create({
          data: { tenantId: auth.tenantId, goodsReceiptId: receipt.id, purchaseOrderLineId: line.id, productId: line.productId, batchId: batch.id, packs: r.packs },
        });
        await applyMovement(tx, {
          tenantId: auth.tenantId, productId: line.productId, batchId: batch.id, locationId: order.locationId,
          kind: 'RECEIPT', quantity: r.packs * line.product.packSize, userId: auth.userId, reference: receipt.id,
          note: `${receipt.number} for ${order.number} from ${order.supplier.name}`,
        });
      }
      for (const [lineId, packs] of incoming) {
        await tx.purchaseOrderLine.update({ where: { id: lineId }, data: { receivedPacks: { increment: packs } } });
      }
      const done = order.lines.every((l) => l.receivedPacks + (incoming.get(l.id) ?? 0) >= l.orderedPacks);
      await tx.purchaseOrder.update({ where: { id }, data: { status: done ? 'RECEIVED' : 'PARTLY_RECEIVED' } });
      return this.loadOrder(tx, id);
    });
  }

  // ---- reorder suggestions ----

  suggestions(auth: AuthContext, locationId: string): Promise<ReorderSuggestionDto[]> {
    const today = lagosToday();
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const rows = await tx.$queryRaw<{
        product_id: string; sku: string; name: string; category: string; pack_size: number; unit_name: string;
        reorder_level: number; pack_cost_kobo: bigint; supplier_id: string | null; supplier_name: string | null;
        on_hand: bigint; on_order: bigint;
      }[]>`
        SELECT p.id AS product_id, p.sku, p.name, p.category, p.pack_size, p.unit_name, p.reorder_level, p.pack_cost_kobo,
               s.id AS supplier_id, s.name AS supplier_name,
               COALESCE((SELECT SUM(l.quantity) FROM stock_levels l JOIN batches b ON b.id = l.batch_id
                         WHERE l.product_id = p.id AND l.location_id = ${locationId}::uuid AND b.expiry_date > ${today}::date), 0) AS on_hand,
               COALESCE((SELECT SUM((ol.ordered_packs - ol.received_packs) * p.pack_size)
                         FROM purchase_order_lines ol JOIN purchase_orders o ON o.id = ol.purchase_order_id
                         WHERE ol.product_id = p.id AND o.location_id = ${locationId}::uuid
                           AND o.status IN ('DRAFT', 'SENT', 'PARTLY_RECEIVED')), 0) AS on_order
        FROM products p LEFT JOIN suppliers s ON s.id = p.preferred_supplier_id
        WHERE p.active AND p.reorder_level > 0
        ORDER BY p.name`;
      return rows
        .map((r) => {
          const onHand = Number(r.on_hand);
          const onOrder = Number(r.on_order);
          return {
            productId: r.product_id, sku: r.sku, name: r.name, category: r.category, packSize: r.pack_size,
            unitName: r.unit_name, onHand, onOrder, reorderLevel: r.reorder_level,
            suggestedPacks: suggestReorderPacks({ onHand, onOrder, reorderLevel: r.reorder_level, packSize: r.pack_size }),
            packCostKobo: r.pack_cost_kobo.toString(), supplierId: r.supplier_id, supplierName: r.supplier_name,
          };
        })
        .filter((r) => r.suggestedPacks > 0);
    });
  }

  /** One draft order per preferred supplier from the chosen suggestions. */
  ordersFromSuggestions(auth: AuthContext, input: OrdersFromSuggestionsRequest): Promise<PurchaseOrderSummaryDto[]> {
    this.assertCanActAt(auth, input.locationId);
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const location = await tx.location.findUnique({ where: { id: input.locationId } });
      if (!location) throw new NotFoundException('Location not found');
      const products = await tx.product.findMany({ where: { id: { in: input.items.map((i) => i.productId) }, active: true } });
      if (products.length !== input.items.length) throw new BadRequestException('One of the products was not found');
      const missing = products.filter((p) => !p.preferredSupplierId);
      if (missing.length) {
        throw new BadRequestException(`Set a usual supplier first for: ${missing.slice(0, 5).map((p) => p.name).join(', ')}`);
      }
      const packsById = new Map(input.items.map((i) => [i.productId, i.packs]));
      const bySupplier = new Map<string, typeof products>();
      for (const p of products) bySupplier.set(p.preferredSupplierId!, [...(bySupplier.get(p.preferredSupplierId!) ?? []), p]);

      const created: string[] = [];
      for (const [supplierId, items] of bySupplier) {
        const order = await tx.purchaseOrder.create({
          data: {
            tenantId: auth.tenantId, number: await this.nextNumber(tx, auth.tenantId, 'PO'), supplierId,
            locationId: location.id, createdById: auth.userId, note: 'Created from reorder suggestions',
          },
        });
        await tx.purchaseOrderLine.createMany({
          data: items.map((p) => ({
            tenantId: auth.tenantId, purchaseOrderId: order.id, productId: p.id,
            orderedPacks: packsById.get(p.id)!, packCostKobo: p.packCostKobo,
          })),
        });
        created.push(order.id);
      }
      const rows = await tx.purchaseOrder.findMany({
        where: { id: { in: created } }, include: { supplier: true, location: true, lines: true }, orderBy: { number: 'asc' },
      });
      return rows.map(summary);
    });
  }

  /** Change a product's usual supplier. */
  setPreferredSupplier(auth: AuthContext, productId: string, supplierId: string | null): Promise<{ ok: true }> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      if (supplierId && !(await tx.supplier.findUnique({ where: { id: supplierId } }))) throw new NotFoundException('Supplier not found');
      const updated = await tx.product.updateMany({ where: { id: productId }, data: { preferredSupplierId: supplierId } });
      if (updated.count === 0) throw new NotFoundException('Product not found');
      return { ok: true as const };
    });
  }
}
