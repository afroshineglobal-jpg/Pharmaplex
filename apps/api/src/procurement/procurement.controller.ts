import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  createPurchaseOrderSchema, createSupplierSchema, ordersFromSuggestionsSchema, receiveGoodsSchema, updatePurchaseOrderSchema,
  type CreatePurchaseOrderRequest, type CreateSupplierRequest, type OrdersFromSuggestionsRequest,
  type ReceiveGoodsRequest, type UpdatePurchaseOrderRequest,
} from '@pharmaplex/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { EventsService } from '../events/events.service';
import { ProcurementService } from './procurement.service';

const optionalUuid = new ParseUUIDPipe({ optional: true });
const statusPipe = new ZodPipe(z.enum(['OPEN', 'DRAFT', 'SENT', 'PARTLY_RECEIVED', 'RECEIVED', 'CANCELLED']).optional());
const preferredSupplierSchema = z.object({ supplierId: z.string().uuid().nullable() });
const BUYERS = ['OWNER', 'PHARMACIST', 'STOREKEEPER'] as const;

@Controller()
export class ProcurementController {
  constructor(private readonly procurement: ProcurementService, private readonly events: EventsService) {}

  private async changed<T>(auth: AuthContext, work: Promise<T>, stock = false): Promise<T> {
    const result = await work;
    this.events.publish(auth.tenantId, { type: stock ? 'stock.changed' : 'order.changed' });
    return result;
  }

  @Get('suppliers')
  suppliers(@Auth() auth: AuthContext) {
    return this.procurement.suppliers(auth);
  }

  @Post('suppliers')
  @Roles(...BUYERS)
  createSupplier(@Auth() auth: AuthContext, @Body(new ZodPipe(createSupplierSchema)) body: CreateSupplierRequest) {
    return this.procurement.createSupplier(auth, body);
  }

  @Patch('products/:productId/preferred-supplier')
  @Roles('OWNER', 'PHARMACIST')
  setPreferredSupplier(
    @Auth() auth: AuthContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body(new ZodPipe(preferredSupplierSchema)) body: { supplierId: string | null },
  ) {
    return this.procurement.setPreferredSupplier(auth, productId, body.supplierId);
  }

  @Get('purchase-orders')
  orders(
    @Auth() auth: AuthContext,
    @Query('status', statusPipe) status?: string,
    @Query('locationId', optionalUuid) locationId?: string,
    @Query('supplierId', optionalUuid) supplierId?: string,
  ) {
    return this.procurement.orders(auth, { status, locationId, supplierId });
  }

  @Get('purchase-orders/:id')
  order(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.procurement.order(auth, id);
  }

  @Post('purchase-orders')
  @Roles(...BUYERS)
  create(@Auth() auth: AuthContext, @Body(new ZodPipe(createPurchaseOrderSchema)) body: CreatePurchaseOrderRequest) {
    return this.changed(auth, this.procurement.createOrder(auth, body));
  }

  @Patch('purchase-orders/:id')
  @Roles(...BUYERS)
  update(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updatePurchaseOrderSchema)) body: UpdatePurchaseOrderRequest) {
    return this.changed(auth, this.procurement.updateOrder(auth, id, body));
  }

  @Post('purchase-orders/:id/send')
  @Roles(...BUYERS)
  send(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.changed(auth, this.procurement.sendOrder(auth, id));
  }

  @Post('purchase-orders/:id/cancel')
  @Roles(...BUYERS)
  cancel(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.changed(auth, this.procurement.cancelOrder(auth, id));
  }

  @Post('purchase-orders/:id/receipts')
  @Roles(...BUYERS)
  receive(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(receiveGoodsSchema)) body: ReceiveGoodsRequest) {
    return this.changed(auth, this.procurement.receiveGoods(auth, id, body), true);
  }

  @Get('reorder-suggestions')
  suggestions(@Auth() auth: AuthContext, @Query('locationId', ParseUUIDPipe) locationId: string) {
    return this.procurement.suggestions(auth, locationId);
  }

  @Post('reorder-suggestions/orders')
  @Roles(...BUYERS)
  fromSuggestions(@Auth() auth: AuthContext, @Body(new ZodPipe(ordersFromSuggestionsSchema)) body: OrdersFromSuggestionsRequest) {
    return this.changed(auth, this.procurement.ordersFromSuggestions(auth, body));
  }
}
