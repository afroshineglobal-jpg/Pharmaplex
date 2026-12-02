import { Body, Delete, Get, Headers, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import type { ProductImageDto } from '@pharmaplex/contracts';
import { Can, Public } from '../../../auth/decorators';
import { ApiController } from '../../../platform/http/api-version';
import { ProductImagesService } from '../product-images.service';

/** /api/v1/products/:id/images: product photos (ADR 0016). */
@ApiController('products')
export class ProductImagesController {
  constructor(private readonly images: ProductImagesService) {}

  @Get(':id/images')
  @Can('stock.view')
  list(@Param('id', new ParseUUIDPipe()) id: string): Promise<ProductImageDto[]> {
    return this.images.list(id);
  }

  /** The photo as the request body (JPEG, PNG or WebP, up to 5 MB). */
  @Post(':id/images')
  @Can('stock.manage')
  add(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('content-type') type: string | undefined,
    @Body() body: Buffer,
  ): Promise<ProductImageDto[]> {
    return this.images.add(id, type?.split(';')[0]?.trim(), Buffer.isBuffer(body) ? body : undefined);
  }

  @Post(':id/images/:imageId/main')
  @Can('stock.manage')
  main(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('imageId', new ParseUUIDPipe()) imageId: string,
  ): Promise<ProductImageDto[]> {
    return this.images.makeMain(id, imageId);
  }

  @Delete(':id/images/:imageId')
  @Can('stock.manage')
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('imageId', new ParseUUIDPipe()) imageId: string,
  ): Promise<ProductImageDto[]> {
    return this.images.remove(id, imageId);
  }
}

/** GET /api/v1/shop/:tenant/images/:imageId: a product photo, public and cached. */
@ApiController('shop/:tenant/images')
export class ShopImagesController {
  constructor(private readonly images: ProductImagesService) {}

  @Public()
  @Get(':imageId')
  async file(
    @Param('tenant') tenant: string,
    @Param('imageId', new ParseUUIDPipe()) imageId: string,
    @Res() reply: { header(k: string, v: string): unknown; send(b: Buffer): void },
  ): Promise<void> {
    const f = await this.images.file(tenant, imageId);
    reply.header('content-type', f.mime);
    // An id always names the same bytes.
    reply.header('cache-control', 'public, max-age=31536000, immutable');
    reply.header('x-content-type-options', 'nosniff');
    reply.send(f.data);
  }
}
