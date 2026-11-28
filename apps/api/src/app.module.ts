import { DynamicModule, Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { APP_CONFIG, AppConfig } from './config';
import { DashboardController } from './dashboard/dashboard.controller';
import { HealthController } from './health/health.controller';
import { PrismaModule } from './prisma/prisma.module';
import { ProcurementController } from './procurement/procurement.controller';
import { ProcurementService } from './procurement/procurement.service';
import { StockController } from './stock/stock.controller';
import { StockService } from './stock/stock.service';

@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [PrismaModule, AuthModule],
      controllers: [DashboardController, HealthController, StockController, ProcurementController],
      providers: [{ provide: APP_CONFIG, useValue: config }, StockService, ProcurementService],
      exports: [APP_CONFIG],
    };
  }
}
