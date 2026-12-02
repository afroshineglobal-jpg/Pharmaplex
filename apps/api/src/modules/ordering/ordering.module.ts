import { Module } from '@nestjs/common';
import { CommerceModule } from '../commerce/commerce.module';
import { OnlineOrdersController, ShopController } from './http/ordering.controllers';
import { OrdersService } from './orders.service';
import { ShopService } from './shop.service';

/**
 * P6 Retail commerce (ACR-07, ADR 0015): the online shop's API, online orders
 * and the pharmacist's prescription reviews.
 */
@Module({
  imports: [CommerceModule],
  controllers: [ShopController, OnlineOrdersController],
  providers: [ShopService, OrdersService],
})
export class OrderingModule {}
