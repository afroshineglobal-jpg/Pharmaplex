import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  type CreatePaymentIntent,
  createPaymentIntentSchema,
  type IntegrationChannel,
  integrationChannelSchema,
  type IntegrationsDto,
  type PaymentIntentDto,
  type ProviderAccountDto,
  type SaveProviderAccount,
  saveProviderAccountSchema,
  type TestResult,
  type TestSms,
  testSmsSchema,
} from '@pharmaplex/contracts';
import { RequestContext } from '@pharmaplex/platform';
import { z } from 'zod';
import { Can, Public } from '../../../auth/decorators';
import { ApiController } from '../../../platform/http/api-version';
import { AppError } from '../../../platform/http/app-error';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe';
import { IntegrationsService } from '../integrations.service';
import { PaymentsService } from '../payments.service';

const channelOf = (c: string): IntegrationChannel => {
  const parsed = integrationChannelSchema.safeParse(c.toUpperCase());
  if (!parsed.success) throw AppError.notFound('Unknown channel');
  return parsed.data;
};
const testPaymentSchema = z.object({ email: z.string().email(), returnUrl: z.string().url() });
const tenantId = () => RequestContext.requireTenant().tenantId;

/** /api/v1/integrations: SMS and payment gateways (Settings → Integrations). */
@ApiController('integrations')
export class IntegrationsController {
  constructor(
    private readonly integrations: IntegrationsService,
    private readonly payments: PaymentsService,
  ) {}

  @Get()
  @Can('integrations.manage')
  list(): Promise<IntegrationsDto> {
    return this.integrations.list();
  }

  @Get('messages')
  @Can('integrations.manage')
  messages() {
    return this.integrations.messages();
  }

  @Post()
  @Can('integrations.manage')
  create(
    @Body(new ZodValidationPipe(saveProviderAccountSchema)) body: SaveProviderAccount,
  ): Promise<ProviderAccountDto> {
    return this.integrations.save(null, body);
  }

  @Put(':channel/:id')
  @Can('integrations.manage')
  update(
    @Param('channel') channel: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(saveProviderAccountSchema)) body: SaveProviderAccount,
  ): Promise<ProviderAccountDto> {
    if (channelOf(channel) !== body.channel) throw AppError.badRequest('Channel does not match');
    return this.integrations.save(id, body);
  }

  @Delete(':channel/:id')
  @Can('integrations.manage')
  @HttpCode(204)
  remove(@Param('channel') channel: string, @Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    return this.integrations.remove(channelOf(channel), id);
  }

  @Post('sms/:id/test')
  @Can('integrations.manage')
  @HttpCode(200)
  testSms(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(testSmsSchema)) body: TestSms,
  ): Promise<TestResult> {
    return this.integrations.testSms(id, body.to);
  }

  /** Starts a 1.00 test payment and returns the gateway's checkout page. */
  @Post('payment/:id/test')
  @Can('integrations.manage')
  @HttpCode(200)
  async testPayment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(testPaymentSchema)) body: z.infer<typeof testPaymentSchema>,
  ): Promise<TestResult> {
    try {
      const intent = await this.payments.create(tenantId(), {
        purpose: 'TEST',
        sourceRef: `TEST-${Date.now()}`,
        amountKobo: '100',
        customerEmail: body.email,
        returnUrl: body.returnUrl,
        providerAccountId: id,
      });
      return {
        ok: true,
        message: intent.checkoutUrl
          ? 'Open the checkout page to pay 1.00 with a test card'
          : 'Created; no checkout page for this method',
        providerRef: intent.providerRef,
        checkoutUrl: intent.checkoutUrl,
      };
    } catch (e) {
      if (e instanceof AppError && e.code === 'PAYMENT_PROVIDER_ERROR') return { ok: false, message: e.message };
      throw e;
    }
  }
}

/** /api/v1/payments: payment intents, for staff. The shop (P6) uses the same service. */
@ApiController('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('intents')
  @Can('payments.reconcile')
  create(@Body(new ZodValidationPipe(createPaymentIntentSchema)) body: CreatePaymentIntent): Promise<PaymentIntentDto> {
    return this.payments.create(tenantId(), body);
  }

  @Get('intents')
  @Can('payments.reconcile')
  list(@Query('sourceRef') sourceRef?: string): Promise<PaymentIntentDto[]> {
    return this.payments.list(tenantId(), sourceRef);
  }

  @Get('intents/:id')
  @Can('payments.reconcile')
  get(@Param('id', new ParseUUIDPipe()) id: string): Promise<PaymentIntentDto> {
    return this.payments.get(tenantId(), id);
  }

  @Post('intents/:id/verify')
  @Can('payments.reconcile')
  @HttpCode(200)
  verify(@Param('id', new ParseUUIDPipe()) id: string): Promise<PaymentIntentDto> {
    return this.payments.verify(tenantId(), id);
  }

  @Post('intents/:id/mark-paid')
  @Can('payments.reconcile')
  @HttpCode(200)
  markPaid(@Param('id', new ParseUUIDPipe()) id: string): Promise<PaymentIntentDto> {
    return this.payments.markPaid(tenantId(), id);
  }
}

type RawReq = { rawBody?: Buffer; headers: Record<string, string | string[] | undefined> };
type RawReply = { status(code: number): RawReply; send(body: unknown): void };

/**
 * POST /api/v1/payments/webhooks/:tenant/:accountId: gateway webhooks. No
 * sign-in: the gateway's signature is checked instead. Answers in the plain
 * shape gateways expect, outside the v1 envelope.
 */
@Controller({ path: 'payments/webhooks', version: '1' })
export class PaymentWebhooksController {
  constructor(private readonly payments: PaymentsService) {}

  @Public()
  @Post(':tenant/:accountId')
  async receive(
    @Param('tenant') tenant: string,
    @Param('accountId') accountId: string,
    @Req() req: RawReq,
    @Res() reply: RawReply,
  ): Promise<void> {
    const headers = Object.fromEntries(
      Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v[0] : v]),
    );
    const r = await this.payments.webhook(tenant, accountId, req.rawBody?.toString('utf8') ?? '', headers);
    reply.status(r.status).send({ received: r.status < 300, outcome: r.outcome });
  }
}
