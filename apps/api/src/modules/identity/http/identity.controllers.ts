import { Body, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  type CategoryDto,
  createCategorySchema,
  type LocationAdmin,
  type RenameCategory,
  renameCategorySchema,
  type SaveLocation,
  saveLocationSchema,
  type CreateUser,
  createUserSchema,
  type RoleDto,
  type SaveRole,
  saveRoleSchema,
  type Settings,
  settingsSchema,
  type UpdateUser,
  updateUserSchema,
  type UserDto,
} from '@pharmaplex/contracts';
import { Can } from '../../../auth/decorators';
import { ApiController } from '../../../platform/http/api-version';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe';
import { CompanyService } from '../company.service';
import { IdentityService } from '../identity.service';

/** GET/PATCH /api/v1/settings: company name, currency, country. */
@ApiController('settings')
export class SettingsController {
  constructor(private readonly identity: IdentityService) {}

  @Get()
  @Can('settings.manage')
  get(): Promise<Settings> {
    return this.identity.getSettings();
  }

  @Patch()
  @Can('settings.manage')
  update(@Body(new ZodValidationPipe(settingsSchema)) body: Settings): Promise<Settings> {
    return this.identity.updateSettings(body);
  }
}

/** /api/v1/roles: built-in roles and the owner's own, each a list of functions. */
@ApiController('roles')
export class RolesController {
  constructor(private readonly identity: IdentityService) {}

  @Get()
  @Can('users.manage')
  list(): Promise<RoleDto[]> {
    return this.identity.listRoles();
  }

  @Post()
  @Can('users.manage')
  @HttpCode(201)
  create(@Body(new ZodValidationPipe(saveRoleSchema)) body: SaveRole): Promise<RoleDto> {
    return this.identity.createRole(body);
  }

  @Patch(':id')
  @Can('users.manage')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(saveRoleSchema)) body: SaveRole,
  ): Promise<RoleDto> {
    return this.identity.updateRole(id, body);
  }

  @Delete(':id')
  @Can('users.manage')
  @HttpCode(204)
  remove(@Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    return this.identity.deleteRole(id);
  }
}

/** /api/v1/users: the company's staff accounts. */
@ApiController('users')
export class UsersController {
  constructor(private readonly identity: IdentityService) {}

  @Get()
  @Can('users.manage')
  list(): Promise<UserDto[]> {
    return this.identity.listUsers();
  }

  @Post()
  @Can('users.manage')
  @HttpCode(201)
  create(@Body(new ZodValidationPipe(createUserSchema)) body: CreateUser): Promise<UserDto> {
    return this.identity.createUser(body);
  }

  @Patch(':id')
  @Can('users.manage')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(updateUserSchema)) body: UpdateUser,
  ): Promise<UserDto> {
    return this.identity.updateUser(id, body);
  }
}

/** /api/v1/locations: outlets and warehouses, including closed ones (Settings). */
@ApiController('locations')
export class LocationsController {
  constructor(private readonly company: CompanyService) {}

  @Get()
  @Can('settings.manage')
  list(): Promise<LocationAdmin[]> {
    return this.company.locations();
  }

  @Post()
  @Can('settings.manage')
  @HttpCode(201)
  create(@Body(new ZodValidationPipe(saveLocationSchema)) body: SaveLocation): Promise<LocationAdmin> {
    return this.company.createLocation(body);
  }

  @Patch(':id')
  @Can('settings.manage')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(saveLocationSchema)) body: SaveLocation,
  ): Promise<LocationAdmin> {
    return this.company.updateLocation(id, body);
  }
}

/** /api/v1/categories: the product category list. */
@ApiController('categories')
export class CategoriesController {
  constructor(private readonly company: CompanyService) {}

  /** Anyone signed in may read the list (product forms use it). */
  @Get()
  list(): Promise<CategoryDto[]> {
    return this.company.categories();
  }

  @Post()
  @Can('settings.manage')
  @HttpCode(201)
  create(@Body(new ZodValidationPipe(createCategorySchema)) body: { name: string }): Promise<CategoryDto[]> {
    return this.company.createCategory(body.name);
  }

  /** Rename, or merge when the new name already exists. */
  @Post('rename')
  @Can('settings.manage')
  @HttpCode(200)
  rename(@Body(new ZodValidationPipe(renameCategorySchema)) body: RenameCategory): Promise<CategoryDto[]> {
    return this.company.renameCategory(body);
  }

  @Delete(':name')
  @Can('settings.manage')
  remove(@Param('name') name: string): Promise<CategoryDto[]> {
    return this.company.deleteCategory(decodeURIComponent(name));
  }
}
