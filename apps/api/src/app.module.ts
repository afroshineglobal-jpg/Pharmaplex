import { DynamicModule, Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { APP_CONFIG, AppConfig } from './config';
import { DashboardController } from './dashboard/dashboard.controller';
import { HealthController } from './health/health.controller';
import { PrismaModule } from './prisma/prisma.module';
import { StockController } from './stock/stock.controller';
import { StockService } from './stock/stock.service';

@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [PrismaModule, AuthModule],
      controllers: [DashboardController, HealthController, StockController],
      providers: [{ provide: APP_CONFIG, useValue: config }, StockService],
      exports: [APP_CONFIG],
    };
  }
}
