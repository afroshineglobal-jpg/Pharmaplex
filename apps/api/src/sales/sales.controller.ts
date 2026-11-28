import { Body, Controller, DefaultValuePipe, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  closeShiftSchema, createSaleSchema, openShiftSchema,
  type CloseShiftRequest, type CreateSaleRequest, type OpenShiftRequest,
} from '@pharmaplex/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { SalesService } from './sales.service';
import { ShiftsService } from './shifts.service';

const optionalUuid = new ParseUUIDPipe({ optional: true });
const datePipe = new ZodPipe(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional());

@Controller()
export class SalesController {
  constructor(private readonly sales: SalesService, private readonly shifts: ShiftsService) {}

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

  @Get('till/products')
  catalogue(@Auth() auth: AuthContext, @Query('locationId', ParseUUIDPipe) locationId: string) {
    return this.shifts.catalogue(auth, locationId);
  }

  @Get('shifts/current')
  currentShift(@Auth() auth: AuthContext) {
    return this.shifts.current(auth);
  }

  @Get('shifts')
  listShifts(@Auth() auth: AuthContext, @Query('locationId', optionalUuid) locationId?: string) {
    return this.shifts.list(auth, locationId);
  }

  @Get('shifts/:id')
  shift(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.shifts.get(auth, id);
  }

  @Post('shifts')
  @Roles('OWNER', 'PHARMACIST', 'CASHIER')
  openShift(@Auth() auth: AuthContext, @Body(new ZodPipe(openShiftSchema)) body: OpenShiftRequest) {
    return this.shifts.open(auth, body);
  }

  @Post('shifts/:id/close')
  @Roles('OWNER', 'PHARMACIST', 'CASHIER')
  closeShift(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(closeShiftSchema)) body: CloseShiftRequest) {
    return this.shifts.close(auth, id, body);
  }
}
