import { Module } from '@nestjs/common';
import { CompanyService } from './company.service';
import {
  CategoriesController,
  LocationsController,
  RolesController,
  SettingsController,
  UsersController,
} from './http/identity.controllers';
import { IdentityService } from './identity.service';

/**
 * Identity administration (ADR 0010): company settings, staff accounts and
 * the roles the owner defines. Routes are checked by the auth guard from @Can().
 */
@Module({
  controllers: [SettingsController, RolesController, UsersController, LocationsController, CategoriesController],
  providers: [IdentityService, CompanyService],
})
export class IdentityModule {}
