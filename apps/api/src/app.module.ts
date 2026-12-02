import { DynamicModule, Module } from '@nestjs/common';
import type { Logger } from 'pino';
import { PlatformModule } from './platform/platform.module';
import { DiagnosticsModule } from './modules/diagnostics/diagnostics.module';
import { IdentityModule } from './modules/identity/identity.module';
import { PurchasingModule } from './modules/purchasing/purchasing.module';
import { CommerceModule } from './modules/commerce/commerce.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { OrderingModule } from './modules/ordering/ordering.module';
import { ROOT_LOGGER } from './platform/logging/logger.token';
import { ShelvesController } from './shelves/shelves.controller';
import { CustomersController } from './customers/customers.controller';
import { DiscountCodesController } from './customers/discount-codes.controller';
import { PrescriptionsController } from './customers/prescriptions.controller';
import { InvestorController } from './investor/investor.controller';
import { DemoController } from './demo/demo.controller';
import { AuthModule } from './auth/auth.module';
import { APP_CONFIG, AppConfig } from './config';
import { DashboardController } from './dashboard/dashboard.controller';
import { EventsController } from './events/events.controller';
import { EventsService } from './events/events.service';
import { HealthController } from './health/health.controller';
import { PrismaModule } from './prisma/prisma.module';
import { ProcurementController } from './procurement/procurement.controller';
import { ProcurementService } from './procurement/procurement.service';
import { SalesController } from './sales/sales.controller';
import { SalesService } from './sales/sales.service';
import { ShiftsService } from './sales/shifts.service';
import { StockController } from './stock/stock.controller';
import { StockService } from './stock/stock.service';
import { CatalogueService } from './stock/catalogue.service';

@Module({})
export class AppModule {
  static forRoot(config: AppConfig, logger: Logger): DynamicModule {
    return {
      module: AppModule,
      global: true,
      // PlatformModule: request context, v1 envelope and errors, probes. New
      // bounded-context modules from src/modules are added after it.
      imports: [PrismaModule, AuthModule, PlatformModule, DiagnosticsModule, IdentityModule, PurchasingModule, IntegrationsModule, CommerceModule, OrderingModule],
      controllers: [DashboardController, HealthController, StockController, ProcurementController, SalesController, EventsController, InvestorController, DemoController, ShelvesController, CustomersController, PrescriptionsController, DiscountCodesController],
      providers: [{ provide: APP_CONFIG, useValue: config }, { provide: ROOT_LOGGER, useValue: logger }, StockService, CatalogueService, ProcurementService, SalesService, ShiftsService, EventsService],
      exports: [APP_CONFIG, ROOT_LOGGER],
    };
  }
}
