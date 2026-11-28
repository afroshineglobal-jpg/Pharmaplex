import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, DefaultValuePipe } from '@nestjs/common';
import {
  adjustStockSchema, receiveStockSchema, transferStockSchema,
  type AdjustStockRequest, type ReceiveStockRequest, type TransferStockRequest,
} from '@pharmaplex/contracts';
import type { AuthContext } from '../auth/auth.types';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { EventsService } from '../events/events.service';
import { StockService } from './stock.service';

const optionalUuid = new ParseUUIDPipe({ optional: true });

@Controller()
export class StockController {
  constructor(private readonly stock: StockService, private readonly events: EventsService) {}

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
}
