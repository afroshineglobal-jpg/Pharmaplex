import { Module } from '@nestjs/common';
import { RolesController, SettingsController, UsersController } from './http/identity.controllers';
import { IdentityService } from './identity.service';

/**
 * Identity administration (ADR 0010): company settings, staff accounts and
 * the roles the owner defines. Routes are checked by the auth guard from @Can().
 */
@Module({
  controllers: [SettingsController, RolesController, UsersController],
  providers: [IdentityService],
})
export class IdentityModule {}
