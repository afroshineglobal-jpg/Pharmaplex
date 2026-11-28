import { Body, Controller, DefaultValuePipe, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { createSaleSchema, type CreateSaleRequest } from '@pharmaplex/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { SalesService } from './sales.service';

const optionalUuid = new ParseUUIDPipe({ optional: true });
const datePipe = new ZodPipe(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional());

@Controller()
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Post('sales')
  @Roles('OWNER', 'PHARMACIST', 'CASHIER')
  create(@Auth() auth: AuthContext, @Body(new ZodPipe(createSaleSchema)) body: CreateSaleRequest) {
    return this.sales.create(auth, body);
  }

  @Get('sales')
  list(@Auth() auth: AuthContext, @Query('locationId', optionalUuid) locationId?: string, @Query('date', datePipe) date?: string) {
    return this.sales.list(auth, { locationId, date });
  }

  @Get('sales/:id')
  get(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.get(auth, id);
  }

  @Get('reports/sales')
  report(
    @Auth() auth: AuthContext,
    @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number,
    @Query('locationId', optionalUuid) locationId?: string,
  ) {
    return this.sales.report(auth, Math.min(Math.max(days, 1), 366), locationId);
  }
}
