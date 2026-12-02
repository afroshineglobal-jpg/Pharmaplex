import { Injectable } from '@nestjs/common';
import type { ProductImageDto } from '@pharmaplex/contracts';
import { PRODUCT_IMAGE_MAX_BYTES, PRODUCT_IMAGE_MAX_COUNT, PRODUCT_IMAGE_MIME } from '@pharmaplex/contracts';
import type { TenantTx } from '@pharmaplex/db';
import { RequestContext, uuidv7 } from '@pharmaplex/platform';
import { sniffMime } from '../../customers/prescriptions.controller';
import { TenantDb } from '../../platform/db/tenant-db';
import { AppError } from '../../platform/http/app-error';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Product photos (ADR 0016), kept in the database until object storage is set
 * up. Staff add, order and remove them; anyone may fetch one by id (product
 * photos are public, and ids are never reused, so they cache for good).
 */
@Injectable()
export class ProductImagesService {
  constructor(
    private readonly db: TenantDb,
    private readonly prisma: PrismaService,
  ) {}

  list(productId: string): Promise<ProductImageDto[]> {
    return this.db.read(async (tx) => {
      await productOrThrow(tx, productId);
      return (await rows(tx, productId)).map(dto);
    });
  }

  add(productId: string, mime: string | undefined, body: Buffer | undefined): Promise<ProductImageDto[]> {
    if (!mime || !(PRODUCT_IMAGE_MIME as readonly string[]).includes(mime)) {
      throw AppError.badRequest('Send a JPEG, PNG or WebP photo');
    }
    if (!body?.length) throw AppError.badRequest('The file is empty');
    if (body.length > PRODUCT_IMAGE_MAX_BYTES)
      throw new AppError('PAYLOAD_TOO_LARGE', 413, 'A photo can be up to 5 MB');
    if (sniffMime(body) !== mime) throw AppError.badRequest('That file is not a readable photo');
    const ctx = RequestContext.requireTenant();
    return this.db.run(async (tx) => {
      await productOrThrow(tx, productId);
      const existing = await rows(tx, productId);
      if (existing.length >= PRODUCT_IMAGE_MAX_COUNT) {
        throw AppError.conflict('TOO_MANY_IMAGES', `A product can have up to ${PRODUCT_IMAGE_MAX_COUNT} photos`);
      }
      await tx.productImage.create({
        data: {
          id: uuidv7(),
          tenantId: ctx.tenantId,
          productId,
          mime,
          sizeBytes: body.length,
          data: new Uint8Array(body),
          position: existing.length,
          createdBy: ctx.userId,
        },
      });
      return (await rows(tx, productId)).map(dto);
    });
  }

  /** Makes one photo the main one; the others keep their order behind it. */
  makeMain(productId: string, imageId: string): Promise<ProductImageDto[]> {
    return this.db.run(async (tx) => {
      const list = await rows(tx, productId);
      if (!list.some((r) => r.id === imageId)) throw AppError.notFound('Photo not found');
      await renumber(tx, [imageId, ...list.filter((r) => r.id !== imageId).map((r) => r.id)]);
      return (await rows(tx, productId)).map(dto);
    });
  }

  remove(productId: string, imageId: string): Promise<ProductImageDto[]> {
    return this.db.run(async (tx) => {
      const n = await tx.productImage.deleteMany({ where: { id: imageId, productId } });
      if (!n.count) throw AppError.notFound('Photo not found');
      await renumber(
        tx,
        (await rows(tx, productId)).map((r) => r.id),
      );
      return (await rows(tx, productId)).map(dto);
    });
  }

  /** The photo itself, for the shop and the admin app (no sign-in). */
  async file(tenantSlug: string, imageId: string): Promise<{ mime: string; data: Buffer }> {
    const tenant = await this.prisma.tenant.findUnique({ where: { slug: tenantSlug } });
    if (!tenant) throw AppError.notFound('Photo not found');
    const img = await this.prisma.withTenant(tenant.id, (tx) => tx.productImage.findUnique({ where: { id: imageId } }));
    if (!img) throw AppError.notFound('Photo not found');
    return { mime: img.mime, data: Buffer.from(img.data) };
  }
}

/** Main photo first, for many products at once (catalogue lists). */
export async function imageIdsFor(tx: TenantTx, productIds: string[]): Promise<Map<string, string[]>> {
  const list = productIds.length
    ? await tx.productImage.findMany({
        where: { productId: { in: productIds } },
        select: { id: true, productId: true },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      })
    : [];
  const out = new Map<string, string[]>();
  for (const r of list) out.set(r.productId, [...(out.get(r.productId) ?? []), r.id]);
  return out;
}

async function productOrThrow(tx: TenantTx, id: string) {
  if (!(await tx.product.findUnique({ where: { id }, select: { id: true } })))
    throw AppError.notFound('Product not found');
}

const rows = (tx: TenantTx, productId: string) =>
  tx.productImage.findMany({
    where: { productId },
    select: { id: true, position: true, mime: true, sizeBytes: true, createdAt: true },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
  });

async function renumber(tx: TenantTx, ids: string[]) {
  for (const [i, id] of ids.entries()) await tx.productImage.update({ where: { id }, data: { position: i } });
}

const dto = (r: {
  id: string;
  position: number;
  mime: string;
  sizeBytes: number;
  createdAt: Date;
}): ProductImageDto => ({
  id: r.id,
  position: r.position,
  mime: r.mime,
  sizeBytes: r.sizeBytes,
  createdAt: r.createdAt.toISOString(),
});
