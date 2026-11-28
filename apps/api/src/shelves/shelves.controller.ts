import { Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  createShelfSchema, setPlacementSchema,
  type CreateShelfRequest, type SetPlacementRequest, type ShelfDetailDto, type ShelfDto,
} from '@pharmaplex/contracts';
import type { AuthContext } from '../auth/auth.types';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService, type TenantTx } from '../prisma/prisma.service';
import { lagosToday } from '../stock/lagos-date';

/** People who look after the shelves. */
const KEEPERS = ['OWNER', 'PHARMACIST', 'STOREKEEPER'] as const;

const naturalCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, 'en', { numeric: true });

/** Racks and shelves inside each location, and the home shelf of each product there. */
@Controller()
export class ShelvesController {
  constructor(private readonly prisma: PrismaService) {}

  private assertOwnLocation(auth: AuthContext, locationId: string) {
    if (auth.role !== 'OWNER' && auth.locationId !== locationId) throw new ForbiddenException('You can only arrange shelves at your own location');
  }

  private async counts(tx: TenantTx, shelfIds: string[]) {
    if (!shelfIds.length) return new Map<string, { n: number; empty: number }>();
    const today = lagosToday();
    const rows = await tx.$queryRaw<{ shelf_id: string; n: bigint; empty: bigint }[]>`
      SELECT pp.shelf_id, COUNT(*) AS n,
        COUNT(*) FILTER (WHERE COALESCE((SELECT SUM(l.quantity) FROM stock_levels l JOIN batches b ON b.id = l.batch_id
          WHERE l.product_id = pp.product_id AND l.location_id = pp.location_id AND b.expiry_date > ${today}::date), 0) = 0) AS empty
      FROM product_placements pp WHERE pp.shelf_id = ANY(${shelfIds}::uuid[]) GROUP BY 1`;
    return new Map(rows.map((r) => [r.shelf_id, { n: Number(r.n), empty: Number(r.empty) }]));
  }

  @Get('shelves')
  list(@Auth() auth: AuthContext, @Query('locationId', ParseUUIDPipe) locationId: string): Promise<ShelfDto[]> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const shelves = (await tx.shelf.findMany({ where: { locationId } })).sort(naturalCode);
      const counts = await this.counts(tx, shelves.map((s) => s.id));
      return shelves.map((s) => ({
        id: s.id, locationId: s.locationId, code: s.code, rack: s.rack, label: s.label,
        productCount: counts.get(s.id)?.n ?? 0, emptyCount: counts.get(s.id)?.empty ?? 0,
      }));
    });
  }

  @Get('shelves/:id')
  shelf(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ShelfDetailDto> {
    const today = lagosToday();
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const s = await tx.shelf.findUnique({ where: { id }, include: { location: true } });
      if (!s) throw new NotFoundException('Shelf not found');
      const products = await tx.$queryRaw<{
        id: string; name: string; sku: string; barcode: string | null; category: string; unit_name: string; pack_size: number; pack_price_kobo: bigint; on_hand: bigint;
      }[]>`
        SELECT p.id, p.name, p.sku, p.barcode, p.category, p.unit_name, p.pack_size, p.pack_price_kobo,
          COALESCE((SELECT SUM(l.quantity) FROM stock_levels l JOIN batches b ON b.id = l.batch_id
            WHERE l.product_id = p.id AND l.location_id = ${s.locationId}::uuid AND b.expiry_date > ${today}::date), 0) AS on_hand
        FROM product_placements pp JOIN products p ON p.id = pp.product_id
        WHERE pp.shelf_id = ${id}::uuid ORDER BY p.name`;
      return {
        id: s.id, locationId: s.locationId, locationName: s.location.name, code: s.code, rack: s.rack, label: s.label,
        productCount: products.length, emptyCount: products.filter((p) => Number(p.on_hand) === 0).length,
        products: products.map((p) => ({
          productId: p.id, name: p.name, sku: p.sku, barcode: p.barcode, category: p.category, unitName: p.unit_name,
          packSize: p.pack_size, packPriceKobo: p.pack_price_kobo.toString(), onHand: Number(p.on_hand),
        })),
      };
    });
  }

  @Post('shelves')
  @Roles(...KEEPERS)
  create(@Auth() auth: AuthContext, @Body(new ZodPipe(createShelfSchema)) body: CreateShelfRequest): Promise<ShelfDto> {
    this.assertOwnLocation(auth, body.locationId);
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      if (!(await tx.location.findUnique({ where: { id: body.locationId } }))) throw new NotFoundException('Location not found');
      const code = body.code.toUpperCase();
      if (await tx.shelf.findFirst({ where: { locationId: body.locationId, code } })) throw new ConflictException(`There is already a shelf ${code} here`);
      const s = await tx.shelf.create({ data: { tenantId: auth.tenantId, locationId: body.locationId, code, rack: body.rack, label: body.label || null } });
      return { id: s.id, locationId: s.locationId, code: s.code, rack: s.rack, label: s.label, productCount: 0, emptyCount: 0 };
    });
  }

  @Put('products/:productId/placement')
  @Roles(...KEEPERS)
  place(@Auth() auth: AuthContext, @Param('productId', ParseUUIDPipe) productId: string, @Body(new ZodPipe(setPlacementSchema)) body: SetPlacementRequest) {
    this.assertOwnLocation(auth, body.locationId);
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      if (!(await tx.product.findUnique({ where: { id: productId } }))) throw new NotFoundException('Product not found');
      const key = { productId_locationId: { productId, locationId: body.locationId } };
      if (body.shelfId === null) {
        await tx.productPlacement.deleteMany({ where: { productId, locationId: body.locationId } });
        return { shelfCode: null };
      }
      const shelf = await tx.shelf.findUnique({ where: { id: body.shelfId } });
      if (!shelf || shelf.locationId !== body.locationId) throw new NotFoundException('That shelf is not at this location');
      await tx.productPlacement.upsert({
        where: key,
        create: { tenantId: auth.tenantId, productId, locationId: body.locationId, shelfId: shelf.id },
        update: { shelfId: shelf.id },
      });
      return { shelfCode: shelf.code };
    });
  }
}
