import { Global, Module } from '@nestjs/common';
import { ProviderHttp } from './http';
import { IntegrationsController, PaymentsController, PaymentWebhooksController } from './http/integrations.controllers';
import { IntegrationsService } from './integrations.service';
import { NotifyService } from './notify.service';
import { PaymentsService } from './payments.service';

/**
 * Provider plug-ins (ADR 0014): SMS and payment gateways as adapters the owner
 * connects in Settings. Global, so any context can send an SMS or take a payment.
 */
@Global()
@Module({
  controllers: [IntegrationsController, PaymentsController, PaymentWebhooksController],
  providers: [ProviderHttp, IntegrationsService, NotifyService, PaymentsService],
  exports: [ProviderHttp, NotifyService, PaymentsService],
})
export class IntegrationsModule {}
