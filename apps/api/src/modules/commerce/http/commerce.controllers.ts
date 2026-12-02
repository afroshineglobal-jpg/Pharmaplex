import { Body, Delete, Get, HttpCode, Ip, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  type AddressDto,
  type AvailabilityRow,
  type BulkVisibility,
  bulkVisibilitySchema,
  type CatalogueRow,
  type ChannelPrice,
  type CommerceSettings,
  commerceSettingsSchema,
  type HoldStock,
  holdStockSchema,
  onlineChannelSchema,
  type OnlineChannelCode,
  type OtpRequested,
  type OtpVerified,
  type ProductVisibility,
  productVisibilitySchema,
  type ReleaseStock,
  releaseStockSchema,
  type RequestOtp,
  requestOtpSchema,
  type ReservationDto,
  type SaveAddress,
  saveAddressSchema,
  type SavePrice,
  savePriceSchema,
  type VerifyOtp,
  verifyOtpSchema,
} from '@pharmaplex/contracts';
import { z } from 'zod';
import { Can, Public } from '../../../auth/decorators';
import { ApiController } from '../../../platform/http/api-version';
import { AppError } from '../../../platform/http/app-error';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe';
import { CatalogueAdminService } from '../catalogue.service';
import { PartyService } from '../party.service';
import { ReservationsService } from '../reservations.service';

const uuidList = z.array(z.string().uuid()).min(1).max(500);
const ids = (text: string | undefined) => {
  const parsed = uuidList.safeParse((text ?? '').split(',').filter(Boolean));
  if (!parsed.success) throw AppError.badRequest('Give productIds as a comma-separated list');
  return parsed.data;
};
const channelOf = (c: string): OnlineChannelCode => {
  const parsed = onlineChannelSchema.safeParse(c.toUpperCase());
  if (!parsed.success) throw AppError.notFound('Unknown channel');
  return parsed.data;
};

/** /api/v1/commerce/...: the online catalogue, base prices and online selling settings. */
@ApiController('commerce')
export class CommerceController {
  constructor(private readonly catalogue: CatalogueAdminService) {}

  @Get('catalogue')
  @Can('commerce.catalogue.manage')
  list(@Query('q') q?: string, @Query('listed') listed?: string): Promise<CatalogueRow[]> {
    return this.catalogue.list({ q, listed: listed ? channelOf(listed) : undefined });
  }

  @Patch('catalogue/:productId')
  @Can('commerce.catalogue.manage')
  @HttpCode(204)
  visibility(
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body(new ZodValidationPipe(productVisibilitySchema)) body: ProductVisibility,
  ): Promise<void> {
    return this.catalogue.setVisibility(productId, body);
  }

  @Post('catalogue/bulk')
  @Can('commerce.catalogue.manage')
  @HttpCode(204)
  bulk(@Body(new ZodValidationPipe(bulkVisibilitySchema)) body: BulkVisibility): Promise<void> {
    return this.catalogue.bulkVisibility(body);
  }

  @Get('prices/:channel')
  @Can('commerce.catalogue.manage')
  prices(@Param('channel') channel: string, @Query('productIds') productIds?: string): Promise<ChannelPrice[]> {
    return this.catalogue.prices(channelOf(channel), ids(productIds));
  }

  @Put('prices/:channel/:productId')
  @Can('commerce.catalogue.manage')
  @HttpCode(204)
  savePrice(
    @Param('channel') channel: string,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body(new ZodValidationPipe(savePriceSchema)) body: SavePrice,
  ): Promise<void> {
    return this.catalogue.savePrice(channelOf(channel), productId, body);
  }

  @Delete('prices/:channel/:productId')
  @Can('commerce.catalogue.manage')
  @HttpCode(204)
  removePrice(
    @Param('channel') channel: string,
    @Param('productId', new ParseUUIDPipe()) productId: string,
  ): Promise<void> {
    return this.catalogue.removePrice(channelOf(channel), productId);
  }

  @Get('settings')
  @Can('settings.manage')
  settings(): Promise<CommerceSettings> {
    return this.catalogue.getSettings();
  }

  @Patch('settings')
  @Can('settings.manage')
  saveSettings(@Body(new ZodValidationPipe(commerceSettingsSchema)) body: CommerceSettings): Promise<CommerceSettings> {
    return this.catalogue.updateSettings(body);
  }
}

/** /api/v1/reservations: stock held for baskets and orders. */
@ApiController('reservations')
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Get()
  @Can('reservations.view')
  list(
    @Query('locationId') locationId?: string,
    @Query('open') open?: string,
    @Query('sourceRef') sourceRef?: string,
  ): Promise<ReservationDto[]> {
    if (locationId && !z.string().uuid().safeParse(locationId).success) throw AppError.badRequest('Unknown location');
    return this.reservations.list({ locationId, open: open === 'true', sourceRef });
  }

  @Get('availability')
  @Can('stock.view')
  availability(
    @Query('locationId', new ParseUUIDPipe()) locationId: string,
    @Query('productIds') productIds?: string,
  ): Promise<AvailabilityRow[]> {
    return this.reservations.availability(locationId, ids(productIds));
  }

  @Post()
  @Can('reservations.manage')
  hold(@Body(new ZodValidationPipe(holdStockSchema)) body: HoldStock): Promise<ReservationDto> {
    return this.reservations.hold(body);
  }

  @Post(':id/firm')
  @Can('reservations.manage')
  firm(@Param('id', new ParseUUIDPipe()) id: string): Promise<ReservationDto> {
    return this.reservations.firm(id);
  }

  @Post(':id/release')
  @Can('reservations.manage')
  release(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(releaseStockSchema)) body: ReleaseStock,
  ): Promise<ReservationDto> {
    return this.reservations.release(id, body);
  }
}

/** /api/v1/customers/:id/addresses: delivery addresses. */
@ApiController('customers')
export class CustomerAddressesController {
  constructor(private readonly party: PartyService) {}

  @Get(':id/addresses')
  @Can('customers.serve')
  list(@Param('id', new ParseUUIDPipe()) id: string): Promise<AddressDto[]> {
    return this.party.listAddresses(id);
  }

  @Post(':id/addresses')
  @Can('customers.serve')
  add(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(saveAddressSchema)) body: SaveAddress,
  ): Promise<AddressDto> {
    return this.party.addAddress(id, body);
  }

  @Put(':id/addresses/:addressId')
  @Can('customers.edit')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('addressId', new ParseUUIDPipe()) addressId: string,
    @Body(new ZodValidationPipe(saveAddressSchema)) body: SaveAddress,
  ): Promise<AddressDto> {
    return this.party.updateAddress(id, addressId, body);
  }

  @Delete(':id/addresses/:addressId')
  @Can('customers.edit')
  @HttpCode(204)
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('addressId', new ParseUUIDPipe()) addressId: string,
  ): Promise<void> {
    return this.party.removeAddress(id, addressId);
  }
}

/** /api/v1/otp: one-time codes for shoppers (no sign-in needed). */
@ApiController('otp')
export class OtpController {
  constructor(private readonly party: PartyService) {}

  @Public()
  @Post('request')
  request(@Body(new ZodValidationPipe(requestOtpSchema)) body: RequestOtp, @Ip() ip: string): Promise<OtpRequested> {
    return this.party.requestOtp(body, ip || null);
  }

  @Public()
  @Post('verify')
  @HttpCode(200)
  verify(@Body(new ZodValidationPipe(verifyOtpSchema)) body: VerifyOtp): Promise<OtpVerified> {
    return this.party.verifyOtp(body);
  }
}
