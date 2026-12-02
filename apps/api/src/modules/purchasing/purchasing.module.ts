import { Module } from '@nestjs/common';
import { PurchasingController, SupplierCatalogueController } from './http/purchasing.controller';
import { PurchasingService } from './purchasing.service';

/** Supplier price catalogues, ratings and comparison for purchase orders (ADR 0011). */
@Module({
  controllers: [SupplierCatalogueController, PurchasingController],
  providers: [PurchasingService],
})
export class PurchasingModule {}
