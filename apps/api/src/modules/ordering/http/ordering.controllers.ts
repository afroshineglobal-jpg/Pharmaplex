import {
  Body,
  Delete,
  Get,
  Headers,
  HttpCode,
  Ip,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  type AddressDto,
  type AdvanceOrder,
  advanceOrderSchema,
  type CancelOrder,
  cancelOrderSchema,
  type OrderDto,
  orderStatusSchema,
  type OtpRequested,
  type PlaceOrder,
  placeOrderSchema,
  type ReviewDecision,
  reviewDecisionSchema,
  type RxQueueItem,
  type SaveAddress,
  saveAddressSchema,
  type ShopCustomer,
  type ShopInfo,
  type ShopProduct,
  type ShopProfile,
  shopProfileSchema,
  type ShopQuote,
  type ShopQuoteRequest,
  shopQuoteSchema,
  type ShopSession,
  type ShopSignIn,
  shopSignInSchema,
  type ShopVerify,
  shopVerifySchema,
} from '@pharmaplex/contracts';
import { RequestContext } from '@pharmaplex/platform';
import { Can, Public } from '../../../auth/decorators';
import { ApiController } from '../../../platform/http/api-version';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe';
import { PrismaService } from '../../../prisma/prisma.service';
import { addAddressIn, listAddressesIn, removeAddressIn } from '../../commerce/party.service';
import { OrdersService } from '../orders.service';
import { ShopService } from '../shop.service';

/** Shoppers never see the pharmacy's own notes. */
const forShopper = (o: OrderDto): OrderDto => ({ ...o, staffNote: null });

/**
 * /api/v1/shop/:tenant/...: the online shop. Catalogue and sign-in are open;
 * everything else needs the shopper's token (aud "shop").
 */
@ApiController('shop/:tenant')
export class ShopController {
  constructor(
    private readonly shop: ShopService,
    private readonly orders: OrdersService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Get()
  info(@Param('tenant') tenant: string): Promise<ShopInfo> {
    return this.shop.info(tenant);
  }

  @Public()
  @Get('products')
  products(
    @Param('tenant') tenant: string,
    @Query('q') q?: string,
    @Query('category') category?: string,
    @Query('ids') ids?: string,
  ): Promise<ShopProduct[]> {
    const list = ids
      ?.split(',')
      .filter((x) => /^[0-9a-f-]{36}$/i.test(x))
      .slice(0, 100);
    return this.shop.catalogue(tenant, { q, category, ids: list?.length ? list : undefined });
  }

  @Public()
  @Get('products/:id')
  product(@Param('tenant') tenant: string, @Param('id', new ParseUUIDPipe()) id: string): Promise<ShopProduct> {
    return this.shop.product(tenant, id);
  }

  @Public()
  @Post('sign-in')
  signIn(
    @Param('tenant') tenant: string,
    @Body(new ZodValidationPipe(shopSignInSchema)) body: ShopSignIn,
    @Ip() ip: string,
  ): Promise<OtpRequested> {
    return this.shop.requestCode(tenant, body.phone, ip || null);
  }

  @Public()
  @Post('verify')
  @HttpCode(200)
  verify(
    @Param('tenant') tenant: string,
    @Body(new ZodValidationPipe(shopVerifySchema)) body: ShopVerify,
  ): Promise<ShopSession | { needsName: true }> {
    return this.shop.verify(tenant, body);
  }

  @Public()
  @Get('me')
  async me(@Param('tenant') tenant: string, @Headers('authorization') auth?: string): Promise<ShopCustomer> {
    return this.shop.me(await this.shop.caller(tenant, auth));
  }

  @Public()
  @Patch('me')
  async profile(
    @Param('tenant') tenant: string,
    @Body(new ZodValidationPipe(shopProfileSchema)) body: ShopProfile,
    @Headers('authorization') auth?: string,
  ): Promise<ShopCustomer> {
    return this.shop.updateProfile(await this.shop.caller(tenant, auth), body);
  }

  @Public()
  @Get('addresses')
  async addresses(@Param('tenant') tenant: string, @Headers('authorization') auth?: string): Promise<AddressDto[]> {
    const c = await this.shop.caller(tenant, auth);
    return this.prisma.withTenant(c.tenantId, (tx) => listAddressesIn(tx, c.customerId));
  }

  @Public()
  @Post('addresses')
  async addAddress(
    @Param('tenant') tenant: string,
    @Body(new ZodValidationPipe(saveAddressSchema)) body: SaveAddress,
    @Headers('authorization') auth?: string,
  ): Promise<AddressDto> {
    const c = await this.shop.caller(tenant, auth);
    return this.prisma.withTenant(c.tenantId, (tx) => addAddressIn(tx, c.tenantId, c.customerId, body));
  }

  @Public()
  @Delete('addresses/:id')
  @HttpCode(204)
  async removeAddress(
    @Param('tenant') tenant: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('authorization') auth?: string,
  ): Promise<void> {
    const c = await this.shop.caller(tenant, auth);
    await this.prisma.withTenant(c.tenantId, (tx) => removeAddressIn(tx, c.customerId, id));
  }

  /** The prescription file as the request body (image or PDF, up to 10 MB). */
  @Public()
  @Post('prescriptions')
  async upload(
    @Param('tenant') tenant: string,
    @Headers('authorization') auth: string | undefined,
    @Headers('content-type') type: string | undefined,
    @Body() body: Buffer,
  ): Promise<{ id: string }> {
    const c = await this.shop.caller(tenant, auth);
    return this.shop.upload(c, type?.split(';')[0]?.trim(), Buffer.isBuffer(body) ? body : undefined);
  }

  @Public()
  @Post('quote')
  @HttpCode(200)
  async quote(
    @Param('tenant') tenant: string,
    @Body(new ZodValidationPipe(shopQuoteSchema)) body: ShopQuoteRequest,
    @Headers('authorization') auth?: string,
  ): Promise<ShopQuote> {
    const c = await this.shop.caller(tenant, auth);
    return this.orders.quote(c.tenantId, c.customerId, body);
  }

  @Public()
  @Post('orders')
  async place(
    @Param('tenant') tenant: string,
    @Body(new ZodValidationPipe(placeOrderSchema)) body: PlaceOrder,
    @Headers('authorization') auth?: string,
  ): Promise<OrderDto> {
    const c = await this.shop.caller(tenant, auth);
    return forShopper(await this.orders.place(c.tenantId, c.customerId, body));
  }

  @Public()
  @Get('orders')
  async myOrders(@Param('tenant') tenant: string, @Headers('authorization') auth?: string): Promise<OrderDto[]> {
    const c = await this.shop.caller(tenant, auth);
    return (await this.orders.list(c.tenantId, { customerId: c.customerId })).map(forShopper);
  }

  @Public()
  @Get('orders/:id')
  async myOrder(
    @Param('tenant') tenant: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('authorization') auth?: string,
  ): Promise<OrderDto> {
    const c = await this.shop.caller(tenant, auth);
    return forShopper(await this.orders.get(c.tenantId, id, { customerId: c.customerId }));
  }

  /** Back from the payment page: ask the gateway at once. */
  @Public()
  @Post('orders/:id/check-payment')
  @HttpCode(200)
  async checkPayment(
    @Param('tenant') tenant: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('authorization') auth?: string,
  ): Promise<OrderDto> {
    const c = await this.shop.caller(tenant, auth);
    return forShopper(await this.orders.checkPayment(c.tenantId, id, c.customerId));
  }

  @Public()
  @Post('orders/:id/cancel')
  @HttpCode(200)
  async cancel(
    @Param('tenant') tenant: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('authorization') auth?: string,
  ): Promise<OrderDto> {
    const c = await this.shop.caller(tenant, auth);
    return forShopper(
      await this.orders.cancel(c.tenantId, id, 'Cancelled by the customer', { userId: null, customerId: c.customerId }),
    );
  }
}

const staff = () => {
  const ctx = RequestContext.requireTenant();
  return { tenantId: ctx.tenantId, userId: ctx.userId, locationId: ctx.locationId };
};

/** /api/v1/online-orders: the branch works through online orders and prescription reviews. */
@ApiController('online-orders')
export class OnlineOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @Can('online.orders.manage')
  list(@Query('status') status?: string): Promise<OrderDto[]> {
    const s = staff();
    const statuses = (status ?? '')
      .split(',')
      .filter(Boolean)
      .map((x) => orderStatusSchema.parse(x));
    return this.orders.list(s.tenantId, { locationId: s.locationId, status: statuses });
  }

  @Get('rx-queue')
  @Can('rx.review')
  rxQueue(): Promise<RxQueueItem[]> {
    const s = staff();
    return this.orders.rxQueue(s.tenantId, s.locationId);
  }

  @Post('reviews/:id')
  @Can('rx.review')
  @HttpCode(200)
  decide(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecision,
  ): Promise<OrderDto> {
    const s = staff();
    return this.orders.decide(s.tenantId, id, body.approve, body.note ?? null, s);
  }

  /** The uploaded prescription, for the pharmacist. */
  @Get('prescriptions/:uploadId')
  @Can('rx.review')
  async file(
    @Param('uploadId', new ParseUUIDPipe()) uploadId: string,
    @Res() reply: { header(k: string, v: string): unknown; send(b: Buffer): void },
  ): Promise<void> {
    const s = staff();
    const f = await this.orders.prescriptionFile(s.tenantId, uploadId, s.locationId);
    reply.header('content-type', f.mime);
    reply.header('cache-control', 'private, no-store');
    reply.send(f.data);
  }

  @Get(':id')
  @Can('online.orders.manage')
  get(@Param('id', new ParseUUIDPipe()) id: string): Promise<OrderDto> {
    const s = staff();
    return this.orders.get(s.tenantId, id, { locationId: s.locationId });
  }

  @Post(':id/advance')
  @Can('online.orders.manage')
  @HttpCode(200)
  advance(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(advanceOrderSchema)) body: AdvanceOrder,
  ): Promise<OrderDto> {
    const s = staff();
    return this.orders.advance(s.tenantId, id, body, s);
  }

  @Post(':id/cancel')
  @Can('online.orders.manage')
  @HttpCode(200)
  cancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(cancelOrderSchema)) body: CancelOrder,
  ): Promise<OrderDto> {
    const s = staff();
    return this.orders.cancel(s.tenantId, id, body.reason, { userId: s.userId, locationId: s.locationId });
  }
}
