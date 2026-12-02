import { Module } from '@nestjs/common';
import { CatalogueAdminService } from './catalogue.service';
import {
  CommerceController,
  CustomerAddressesController,
  OtpController,
  ReservationsController,
} from './http/commerce.controllers';
import { ProductImagesController, ShopImagesController } from './http/product-images.controller';
import { PartyService } from './party.service';
import { ProductImagesService } from './product-images.service';
import { ReservationsService } from './reservations.service';

/**
 * P5 Commerce foundations (ACR-07, ADR 0013): the online catalogue and base
 * prices, online prescription modes, stock reservations, customer addresses
 * and one-time codes. The retail portal (P6) and distribution (P7) build on it.
 */
@Module({
  controllers: [
    CommerceController,
    ReservationsController,
    CustomerAddressesController,
    OtpController,
    ProductImagesController,
    ShopImagesController,
  ],
  providers: [CatalogueAdminService, ReservationsService, PartyService, ProductImagesService],
  exports: [CatalogueAdminService, ReservationsService, PartyService],
})
export class CommerceModule {}
