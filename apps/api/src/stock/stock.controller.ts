import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, DefaultValuePipe } from '@nestjs/common';
import {
  adjustStockSchema, createProductSchema, receiveStockSchema, stockImportSchema, transferStockSchema, updateProductInfoSchema,
  type UpdateProductInfoRequest,
  type AdjustStockRequest, type ReceiveStockRequest, type StockImportRequest, type TransferStockRequest,
} from '@pharmaplex/contracts';
import { z } from 'zod';
import { CatalogueService } from './catalogue.service';
import type { AuthContext } from '../auth/auth.types';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { EventsService } from '../events/events.service';
import { StockService } from './stock.service';

const optionalUuid = new ParseUUIDPipe({ optional: true });

@Controller()
export class StockController {
  constructor(private readonly stock: StockService, private readonly events: EventsService, private readonly catalogue: CatalogueService) {}

  private async changed<T>(auth: AuthContext, locationId: string, work: Promise<T>): Promise<T> {
    const result = await work;
    this.events.publish(auth.tenantId, { type: 'stock.changed', locationId });
    return result;
  }

  @Get('locations')
  locations(@Auth() auth: AuthContext) {
    return this.stock.locations(auth);
  }

  @Get('stock')
  list(@Auth() auth: AuthContext, @Query('locationId', optionalUuid) locationId?: string, @Query('search') search?: string) {
    return this.stock.stock(auth, locationId, search);
  }

  @Get('stock/products/:productId')
  product(@Auth() auth: AuthContext, @Param('productId', ParseUUIDPipe) productId: string) {
    return this.stock.productStock(auth, productId);
  }

  @Get('stock/batches/:batchId/history')
  history(@Auth() auth: AuthContext, @Param('batchId', ParseUUIDPipe) batchId: string) {
    return this.stock.batchHistory(auth, batchId);
  }

  @Get('stock/expiring')
  expiring(
    @Auth() auth: AuthContext,
    @Query('days', new DefaultValuePipe(90), ParseIntPipe) days: number,
    @Query('locationId', optionalUuid) locationId?: string,
  ) {
    return this.stock.expiring(auth, Math.min(Math.max(days, 0), 730), locationId);
  }

  @Post('stock/receipts')
  @Roles('OWNER', 'PHARMACIST', 'STOREKEEPER')
  receive(@Auth() auth: AuthContext, @Body(new ZodPipe(receiveStockSchema)) body: ReceiveStockRequest) {
    return this.changed(auth, body.locationId, this.stock.receive(auth, body));
  }

  @Post('stock/adjustments')
  @Roles('OWNER', 'PHARMACIST', 'STOREKEEPER')
  adjust(@Auth() auth: AuthContext, @Body(new ZodPipe(adjustStockSchema)) body: AdjustStockRequest) {
    return this.changed(auth, body.locationId, this.stock.adjust(auth, body));
  }

  @Post('stock/transfers')
  @Roles('OWNER', 'PHARMACIST', 'STOREKEEPER')
  transfer(@Auth() auth: AuthContext, @Body(new ZodPipe(transferStockSchema)) body: TransferStockRequest) {
    return this.changed(auth, body.toLocationId, this.stock.transfer(auth, body));
  }

  /** A new product in the catalogue, with no stock yet. */
  @Post('products')
  @Roles('OWNER', 'PHARMACIST', 'STOREKEEPER')
  createProduct(@Auth() auth: AuthContext, @Body(new ZodPipe(createProductSchema)) body: z.output<typeof createProductSchema>) {
    return this.catalogue.createProduct(auth, body);
  }

  /** What a product is, its uses, and other products with the same salts in stock. */
  @Get('products/:id/info')
  info(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Query('locationId', optionalUuid) locationId?: string) {
    return this.catalogue.info(auth, id, locationId);
  }

  @Patch('products/:id/info')
  @Roles('OWNER', 'PHARMACIST', 'STOREKEEPER')
  updateInfo(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateProductInfoSchema)) body: UpdateProductInfoRequest) {
    return this.catalogue.updateInfo(auth, id, body);
  }

  /** Products and opening stock from a spreadsheet: check first with dryRun, then import. */
  @Post('stock/import')
  @Roles('OWNER', 'PHARMACIST', 'STOREKEEPER')
  async importStock(@Auth() auth: AuthContext, @Body(new ZodPipe(stockImportSchema)) body: StockImportRequest) {
    const result = await this.catalogue.importStock(auth, body);
    if (result.ok && !body.dryRun) this.events.publish(auth.tenantId, { type: 'stock.changed' });
    return result;
  }
}
