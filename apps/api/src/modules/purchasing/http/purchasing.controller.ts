import { Body, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Put, Query } from '@nestjs/common';
import {
  type CatalogueItem,
  type SaveCatalogueItem,
  saveCatalogueItemSchema,
  type SupplierComparison,
  type SupplierRating,
  supplierRatingSchema,
  type SupplierScorecard,
} from '@pharmaplex/contracts';
import { z } from 'zod';
import { Can } from '../../../auth/decorators';
import { ApiController } from '../../../platform/http/api-version';
import { AppError } from '../../../platform/http/app-error';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe';
import { PurchasingService } from '../purchasing.service';

const uuidList = z.array(z.string().uuid()).min(1).max(200);

/** /api/v1/suppliers/...: price catalogues and ratings. */
@ApiController('suppliers')
export class SupplierCatalogueController {
  constructor(private readonly purchasing: PurchasingService) {}

  /** Every active supplier's rating and the facts behind it. */
  @Get('scorecards')
  @Can('purchasing.view')
  scorecards(): Promise<SupplierScorecard[]> {
    return this.purchasing.scorecards();
  }

  @Get(':id/catalogue')
  @Can('purchasing.view')
  catalogue(@Param('id', new ParseUUIDPipe()) id: string): Promise<CatalogueItem[]> {
    return this.purchasing.catalogue(id);
  }

  @Put(':id/catalogue/:productId')
  @Can('suppliers.manage')
  @HttpCode(204)
  save(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body(new ZodValidationPipe(saveCatalogueItemSchema)) body: SaveCatalogueItem,
  ): Promise<void> {
    return this.purchasing.saveItem(id, productId, body);
  }

  @Delete(':id/catalogue/:productId')
  @Can('suppliers.manage')
  @HttpCode(204)
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('productId', new ParseUUIDPipe()) productId: string,
  ): Promise<void> {
    return this.purchasing.removeItem(id, productId);
  }

  @Patch(':id/rating')
  @Can('suppliers.manage')
  rate(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(supplierRatingSchema)) body: SupplierRating,
  ): Promise<SupplierScorecard> {
    return this.purchasing.rate(id, body);
  }
}

/** /api/v1/purchasing/compare?productIds=a,b: suppliers side by side for a purchase order. */
@ApiController('purchasing')
export class PurchasingController {
  constructor(private readonly purchasing: PurchasingService) {}

  @Get('compare')
  @Can('purchasing.view')
  compare(@Query('productIds') productIds: string | undefined): Promise<SupplierComparison> {
    const ids = uuidList.safeParse((productIds ?? '').split(',').filter(Boolean));
    if (!ids.success) throw AppError.badRequest('Give productIds as a comma-separated list of product ids');
    return this.purchasing.compare(ids.data);
  }
}
